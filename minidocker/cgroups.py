"""cgroups v2 helpers: CPU and memory limits plus usage accounting."""
import os
import time

CG_ROOT = "/sys/fs/cgroup"
BASE = os.path.join(CG_ROOT, "minikube")


def available() -> bool:
    return os.path.exists(os.path.join(CG_ROOT, "cgroup.controllers")) and os.geteuid() == 0


def _write(path: str, value) -> None:
    with open(path, "w") as f:
        f.write(str(value))


def _read(path: str) -> str:
    with open(path) as f:
        return f.read()


def setup_base() -> None:
    """Create the parent cgroup and delegate the cpu + memory controllers to it."""
    os.makedirs(BASE, exist_ok=True)
    for p in (os.path.join(CG_ROOT, "cgroup.subtree_control"), os.path.join(BASE, "cgroup.subtree_control")):
        try:
            _write(p, "+cpu +memory")
        except OSError:
            pass


class Cgroup:
    def __init__(self, name: str):
        self.path = os.path.join(BASE, name)

    def create(self, cpu_cores: float, mem_mb: int) -> None:
        os.makedirs(self.path, exist_ok=True)
        period = 100_000
        _write(os.path.join(self.path, "cpu.max"), f"{max(int(cpu_cores * period), 1000)} {period}")
        _write(os.path.join(self.path, "memory.max"), int(mem_mb) * 1024 * 1024)
        for knob, val in (("memory.swap.max", 0), ("memory.oom.group", 1)):
            try:
                _write(os.path.join(self.path, knob), val)
            except OSError:
                pass

    @property
    def procs_file(self) -> str:
        return os.path.join(self.path, "cgroup.procs")

    def cpu_seconds(self) -> float:
        for line in _read(os.path.join(self.path, "cpu.stat")).splitlines():
            if line.startswith("usage_usec"):
                return int(line.split()[1]) / 1e6
        return 0.0

    def memory_mb(self) -> float:
        return int(_read(os.path.join(self.path, "memory.current"))) / 1024 / 1024

    def oom_kills(self) -> int:
        try:
            for line in _read(os.path.join(self.path, "memory.events")).splitlines():
                if line.startswith("oom_kill "):
                    return int(line.split()[1])
        except OSError:
            pass
        return 0

    def destroy(self) -> None:
        try:
            _write(os.path.join(self.path, "cgroup.kill"), 1)
        except OSError:
            pass
        for _ in range(10):
            try:
                os.rmdir(self.path)
                return
            except OSError:
                time.sleep(0.1)
