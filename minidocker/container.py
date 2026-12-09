"""Container lifecycle: create, start, stop, delete, exec, logs and live stats."""
import os
import resource
import subprocess
import threading
import time
from typing import Dict, Optional

import psutil

from . import cgroups, namespaces
from .config import DATA_DIR, ROOTFS


class Container:
    def __init__(self, cid, name, command, cpu, mem_mb, image, logfile):
        self.id, self.name, self.command = cid, name, command
        self.cpu, self.mem_mb, self.image = cpu, mem_mb, image
        self.logfile = logfile
        self.proc: Optional[subprocess.Popen] = None
        self.cgroup: Optional[cgroups.Cgroup] = None
        self.status = "created"
        self.exit_code: Optional[int] = None
        self.reason = ""
        self.started_at = 0.0
        self._last = (time.time(), 0.0)  # (timestamp, cpu seconds) for CPU % calculation

    @property
    def pid(self):
        return self.proc.pid if self.proc else None


class ContainerManager:
    def __init__(self, data_dir: str = DATA_DIR, rootfs: str = ROOTFS):
        self.rootfs = rootfs
        self.dir = os.path.join(data_dir, "containers")
        os.makedirs(self.dir, exist_ok=True)
        self.native = namespaces.native_supported(rootfs)
        self.isolation = "namespaces+cgroups-v2" if self.native else "process (dev mode)"
        self.containers: Dict[str, Container] = {}
        self.lock = threading.RLock()
        if self.native:
            cgroups.setup_base()

    # ---------------------------------------------------------------- lifecycle
    def run(self, cid, name, command, cpu=0.5, mem_mb=128, image="busybox") -> Container:
        with self.lock:
            if cid in self.containers:
                raise ValueError(f"container {cid} already exists")
            c = Container(cid, name, command, cpu, mem_mb, image, os.path.join(self.dir, f"{cid}.log"))
            self.containers[cid] = c
        logf = open(c.logfile, "ab", buffering=0)
        if self.native:
            c.cgroup = cgroups.Cgroup(cid)
            c.cgroup.create(cpu, mem_mb)
            argv = namespaces.isolated_command(command, name, self.rootfs)
            procs_file = c.cgroup.procs_file

            def pre():  # runs in the child before exec: join the cgroup so every descendant is limited
                with open(procs_file, "w") as f:
                    f.write(str(os.getpid()))
        else:
            argv = ["/bin/sh", "-c", command]
            limit = int((mem_mb + 192) * 1024 * 1024)

            def pre():  # dev-mode approximation of the memory cgroup
                resource.setrlimit(resource.RLIMIT_AS, (limit, limit))

        c.proc = subprocess.Popen(argv, stdout=logf, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, preexec_fn=pre)
        c.status, c.started_at = "running", time.time()
        return c

    def stop(self, cid: str, grace: float = 2.0) -> None:
        c = self.containers.get(cid)
        if not c:
            return
        if c.proc and c.proc.poll() is None:
            self._kill_tree(c.proc.pid, grace)
            try:
                c.proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
        was_running = c.status == "running"
        self._refresh(c)
        if was_running and c.reason != "OOMKilled":
            c.status, c.exit_code, c.reason = "exited", 143, "Stopped"

    def remove(self, cid: str) -> None:
        self.stop(cid)
        with self.lock:
            c = self.containers.pop(cid, None)
        if c:
            if c.cgroup:
                c.cgroup.destroy()
            try:
                os.remove(c.logfile)
            except OSError:
                pass

    def stop_all(self) -> None:
        for cid in list(self.containers):
            try:
                self.stop(cid, grace=0.5)
            except Exception:
                pass

    @staticmethod
    def _kill_tree(pid: int, grace: float) -> None:
        try:
            parent = psutil.Process(pid)
            procs = parent.children(recursive=True) + [parent]
        except psutil.NoSuchProcess:
            return
        for p in procs:
            try:
                p.terminate()
            except psutil.NoSuchProcess:
                pass
        _, alive = psutil.wait_procs(procs, timeout=grace)
        for p in alive:
            try:
                p.kill()
            except psutil.NoSuchProcess:
                pass

    # ------------------------------------------------------------------- status
    def _refresh(self, c: Container) -> None:
        if c.status != "running" or not c.proc:
            return
        rc = c.proc.poll()
        if rc is None:
            return
        c.exit_code = rc
        c.status = "exited"
        oom = c.cgroup.oom_kills() > 0 if c.cgroup else False
        if oom or rc in (137, -9) or (c.cgroup is None and rc in (-11, -6)):
            c.reason = "OOMKilled"
        elif rc == 0:
            c.reason = "Completed"
        else:
            c.reason = f"Error (exit {rc})"

    def stats(self, c: Container) -> dict:
        self._refresh(c)
        if c.status != "running":
            return {"cpu_pct": 0.0, "mem_mb": 0.0}
        now = time.time()
        try:
            if c.cgroup:
                cpu_s, mem = c.cgroup.cpu_seconds(), c.cgroup.memory_mb()
            else:
                root = psutil.Process(c.proc.pid)
                tree = root.children(recursive=True) + [root]
                cpu_s = sum(sum(p.cpu_times()[:2]) for p in tree if p.is_running())
                mem = sum(p.memory_info().rss for p in tree if p.is_running()) / 1024 / 1024
        except (psutil.Error, OSError):
            return {"cpu_pct": 0.0, "mem_mb": 0.0}
        t0, s0 = c._last
        pct = max(0.0, (cpu_s - s0) / max(now - t0, 0.001) * 100) if s0 else 0.0
        c._last = (now, cpu_s)
        return {"cpu_pct": round(min(pct, c.cpu * 100 if c.cgroup else 400), 1), "mem_mb": round(mem, 1)}

    def info(self, c: Container) -> dict:
        s = self.stats(c)
        return {"id": c.id, "name": c.name, "status": c.status, "exit_code": c.exit_code, "reason": c.reason,
                "pid": c.pid, "image": c.image, "started_at": c.started_at, **s}

    def list(self) -> list:
        with self.lock:
            return [self.info(c) for c in self.containers.values()]

    # ------------------------------------------------------------- logs / exec
    def logs(self, cid: str, tail: int = 200) -> list:
        c = self.containers.get(cid)
        if not c or not os.path.exists(c.logfile):
            return []
        with open(c.logfile, "rb") as f:
            f.seek(0, 2)
            size = f.tell()
            f.seek(max(0, size - 64 * 1024))
            data = f.read().decode("utf-8", "replace")
        return data.splitlines()[-tail:]

    def exec(self, cid: str, command: str, timeout: float = 10.0) -> dict:
        c = self.containers.get(cid)
        if not c:
            raise KeyError(cid)
        self._refresh(c)
        if c.status != "running":
            return {"exit_code": 1, "output": "container is not running"}
        if self.native:
            kids = psutil.Process(c.proc.pid).children()
            target = kids[0].pid if kids else c.proc.pid
            argv = ["nsenter", "-t", str(target), "-m", "-u", "-i", "-n", "-p", "-r", "-w", "/bin/sh", "-c", command]
        else:
            argv = ["/bin/sh", "-c", command]
        try:
            r = subprocess.run(argv, capture_output=True, text=True, timeout=timeout)
            return {"exit_code": r.returncode, "output": (r.stdout + r.stderr)[-8000:]}
        except subprocess.TimeoutExpired:
            return {"exit_code": 124, "output": "timed out"}
