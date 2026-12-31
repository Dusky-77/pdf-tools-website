import builtins
import platform
import sys
import threading
import traceback
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

LOG_DIR = Path("logs")


class _Tee:
    def __init__(self, stream, file, lock):
        self.stream = stream
        self.file = file
        self.lock = lock

    def write(self, text):
        with self.lock:
            self.stream.write(text)
            self.file.write(text)
        return len(text)

    def flush(self):
        with self.lock:
            self.stream.flush()
            self.file.flush()

    def __getattr__(self, attr):
        return getattr(self.stream, attr)


@contextmanager
def run_log():
    LOG_DIR.mkdir(exist_ok=True)
    path = LOG_DIR / f"fetch_{datetime.now():%Y-%m-%d_%H-%M-%S}.txt"
    out, err, ask = sys.stdout, sys.stderr, builtins.input
    lock = threading.RLock()
    with open(path, "w", encoding="utf-8", errors="replace", buffering=1) as file:
        file.write(f"Started {datetime.now():%Y-%m-%d %H:%M:%S} | Python {platform.python_version()} | {platform.system()} {platform.release()}\n")

        def logged_input(prompt=""):
            answer = ask(prompt)
            file.write(f"{answer}\n")
            return answer

        sys.stdout, sys.stderr, builtins.input = _Tee(out, file, lock), _Tee(err, file, lock), logged_input
        try:
            yield path
        except BaseException:
            file.write(traceback.format_exc())
            raise
        finally:
            sys.stdout, sys.stderr, builtins.input = out, err, ask
            file.write(f"Ended {datetime.now():%Y-%m-%d %H:%M:%S}\n")
            print(f"\nLog saved: {path.resolve()}")
