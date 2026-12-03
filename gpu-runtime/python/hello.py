"""Hello-world CPU workload used by smoke tests."""

import os
import platform
import socket
import sys
import time


def main() -> int:
    started = time.time()
    print(f"python={sys.version.split()[0]}")
    print(f"platform={platform.platform()}")
    print(f"hostname={socket.gethostname()}")
    print(f"job_id={os.environ.get('LGC_JOB_ID', 'unknown')}")
    print(f"working_dir={os.getcwd()}")
    print(f"workspace={os.listdir('.')[:20]}")
    print("Hello from an isolated Lucas GPU Cloud CPU sandbox.")
    time.sleep(1)
    with open('/output/result.txt', 'w', encoding='utf-8') as handle:
        handle.write(f"ok elapsed={time.time() - started:.2f}s\n")
    print("Wrote /output/result.txt")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
