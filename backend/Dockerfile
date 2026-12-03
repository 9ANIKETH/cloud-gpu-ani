# Lucas GPU Cloud — control plane image.
#
# This container runs the FastAPI control plane only. Untrusted client code is
# never executed here: the scheduler launches sibling containers through the
# mounted Docker socket, and those containers have no network and no host
# mounts beyond the job workspace.
#
# Mounting the Docker socket is equivalent to root on the host. If that risk is
# unacceptable, run the backend directly on the host (see docs/INSTALL.md) and
# expose it behind nginx. Never expose this container to the public internet.

FROM python:3.11-slim AS base

ARG DOCKER_CLI_VERSION=27.5.1

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# curl is required by the container healthcheck; the static Docker CLI is what
# the scheduler shells out to.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && curl -fsSL "https://download.docker.com/linux/static/stable/x86_64/docker-${DOCKER_CLI_VERSION}.tgz" \
        -o /tmp/docker.tgz \
    && tar -xzf /tmp/docker.tgz -C /tmp \
    && install -m 0755 /tmp/docker/docker /usr/local/bin/docker \
    && rm -rf /tmp/docker /tmp/docker.tgz /var/lib/apt/lists/*

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY backend/alembic.ini ./alembic.ini
COPY backend/migrations ./migrations

# Run as an unprivileged user. In the image, PROJECT_ROOT resolves to "/", so
# the default "./storage" paths become /storage — the only writable location.
# The Docker socket is group-owned, so the group id is supplied at runtime with
# `group_add` (see docker-compose.yml).
RUN useradd --create-home --uid 10001 --shell /usr/sbin/nologin lucas \
    && mkdir -p /storage \
    && chown -R lucas:lucas /app /storage

USER lucas

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1

CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
