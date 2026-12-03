"""Upload validation and path-traversal protection.

Every archive member is treated as hostile. Extraction never follows symlinks,
never writes outside the target directory, and enforces file-count and
uncompressed-size budgets before writing anything.
"""

from __future__ import annotations

import re
import shutil
import zipfile
from pathlib import Path, PurePosixPath

from fastapi import UploadFile

SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._ -]+")
WINDOWS_RESERVED = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}


class UploadValidationError(ValueError):
    pass


def sanitize_filename(name: str) -> str:
    raw = (name or "").replace("\\", "/").split("/")[-1].strip()
    raw = raw.replace("\x00", "")
    if not raw or raw in {".", ".."}:
        raise UploadValidationError("Invalid filename")
    cleaned = SAFE_NAME_RE.sub("_", raw).strip(" .")
    if not cleaned:
        raise UploadValidationError("Filename has no usable characters")
    stem = cleaned.split(".")[0].upper()
    if stem in WINDOWS_RESERVED:
        cleaned = f"_{cleaned}"
    if len(cleaned) > 120:
        suffix = Path(cleaned).suffix[:20]
        cleaned = f"{Path(cleaned).stem[:90]}{suffix}"
    return cleaned


def validate_extension(filename: str, allowed: set[str]) -> None:
    suffix = Path(filename).suffix.lower()
    if suffix not in allowed:
        raise UploadValidationError(
            f"File type '{suffix or 'none'}' is not allowed. Allowed: {', '.join(sorted(allowed))}"
        )


def validate_relative_path(name: str) -> str:
    """Return a safe POSIX-style relative path or raise."""
    normalized = name.replace("\\", "/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized):
        raise UploadValidationError(f"Absolute path rejected: {name}")
    path = PurePosixPath(normalized)
    if any(part in {"..", ""} for part in path.parts):
        raise UploadValidationError(f"Path traversal rejected: {name}")
    return normalized


def sanitize_relative_path(name: str) -> str:
    """Sanitize every component while preserving the directory structure."""
    validated = validate_relative_path(name)
    parts = [sanitize_filename(part) for part in PurePosixPath(validated).parts if part]
    if not parts:
        raise UploadValidationError("Invalid archive path")
    return "/".join(parts)


async def save_upload(
    upload: UploadFile,
    destination: Path,
    *,
    max_bytes: int,
    allowed_extensions: set[str],
) -> int:
    filename = sanitize_filename(upload.filename or "upload.bin")
    validate_extension(filename, allowed_extensions)
    destination.parent.mkdir(parents=True, exist_ok=True)

    total = 0
    with destination.open("wb") as handle:
        while chunk := await upload.read(1024 * 256):
            total += len(chunk)
            if total > max_bytes:
                handle.close()
                destination.unlink(missing_ok=True)
                raise UploadValidationError(
                    f"Upload exceeds the {max_bytes // (1024 * 1024)} MB limit"
                )
            handle.write(chunk)
    if total == 0:
        destination.unlink(missing_ok=True)
        raise UploadValidationError("Uploaded file is empty")
    return total


def safe_extract_zip(
    archive: Path,
    destination: Path,
    *,
    allowed_extensions: set[str],
    max_files: int,
    max_uncompressed_bytes: int,
) -> int:
    if not zipfile.is_zipfile(archive):
        raise UploadValidationError("Project file is not a valid ZIP archive")
    destination.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(archive) as zf:
        members = zf.infolist()
        if len(members) > max_files:
            raise UploadValidationError(f"Archive contains more than {max_files} entries")

        planned: list[tuple[zipfile.ZipInfo, Path]] = []
        total_size = 0
        seen: set[str] = set()
        for info in members:
            if info.is_dir():
                continue
            mode = (info.external_attr >> 16) & 0o170000
            if mode == 0o120000:
                raise UploadValidationError(f"Symlink rejected: {info.filename}")
            rel = sanitize_relative_path(info.filename)
            validate_extension(rel, allowed_extensions)
            if rel.lower() in seen:
                raise UploadValidationError(f"Duplicate archive entry: {rel}")
            seen.add(rel.lower())

            total_size += info.file_size
            if total_size > max_uncompressed_bytes:
                raise UploadValidationError(
                    f"Archive exceeds {max_uncompressed_bytes // (1024 * 1024)} MB uncompressed"
                )
            if info.file_size > 0 and info.compress_size > 0:
                if info.file_size / info.compress_size > 200:
                    raise UploadValidationError("Suspicious compression ratio rejected")

            target = (destination / rel).resolve()
            if not target.is_relative_to(destination.resolve()):
                raise UploadValidationError(f"Path escapes workspace: {rel}")
            planned.append((info, target))

        for info, target in planned:
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info) as src, target.open("wb") as dst:
                shutil.copyfileobj(src, dst, length=1024 * 256)

    return len(planned)


def read_limited(path: Path, max_bytes: int) -> str:
    if not path.exists():
        return ""
    with path.open("r", encoding="utf-8", errors="replace") as handle:
        return handle.read(max_bytes)
