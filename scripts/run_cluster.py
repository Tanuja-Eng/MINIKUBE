#!/usr/bin/env python3
"""Cluster supervisor: starts masters + workers as real OS processes and lets the dashboard kill/start them.

    python scripts/run_cluster.py                 # 3 masters, 3 workers (dev mode without root)
    sudo $(which python) scripts/run_cluster.py   # real namespaces + cgroups v2 (needs rootfs, see README)
"""
import argparse
import os
import signal
import subprocess
import sys
import threading
import time

import uvicorn
from fastapi import FastAPI, HTTPException

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGS = os.path.join(ROOT, "logs")


class Supervisor:
    def __init__(self):
        self.specs, self.procs = {}, {}
        os.makedirs(LOGS, exist_ok=True)

    def add(self, name, kind, argv):
        self.specs[name] = (kind, argv)

    def start(self, name):
        if self.alive(name):
            return
        kind, argv = self.specs[name]
        log = open(os.path.join(LOGS, f"{name}.log"), "ab")
        self.procs[name] = subprocess.Popen([sys.executable, "-m", *argv], cwd=ROOT, stdout=log, stderr=subprocess.STDOUT,
                                            start_new_session=True)  # own process group: SIGKILL takes its containers too

    def kill(self, name):
        p = self.procs.get(name)
        if p and p.poll() is None:
            os.killpg(p.pid, signal.SIGKILL)
            p.wait()

    def alive(self, name):
        p = self.procs.get(name)
        return bool(p and p.poll() is None)

    def status(self):
        return {n: {"kind": k, "alive": self.alive(n), "pid": self.procs[n].pid if n in self.procs else None}
                for n, (k, _) in self.specs.items()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--masters", type=int, default=3)
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--worker-cpu", type=float, default=2.0)
    ap.add_argument("--worker-mem", type=int, default=1024)
    a = ap.parse_args()

    sup = Supervisor()
    murls = {f"master-{i + 1}": f"http://127.0.0.1:{8000 + i}" for i in range(a.masters)}
    for mid, url in murls.items():
        peers = ",".join(f"{k}={v}" for k, v in murls.items() if k != mid)
        sup.add(mid, "master", ["master.main", "--id", mid, "--port", url.rsplit(":", 1)[1], "--peers", peers])
    for i in range(a.workers):
        sup.add(f"worker-{i + 1}", "worker", ["worker.agent", "--id", f"worker-{i + 1}", "--port", str(9001 + i),
                                              "--masters", ",".join(murls.values()), "--cpu", str(a.worker_cpu), "--mem", str(a.worker_mem)])
    for n in sup.specs:
        sup.start(n)

    app = FastAPI()
    app.get("/procs")(sup.status)

    @app.post("/procs/{name}/{action}")
    def act(name: str, action: str):
        if name not in sup.specs:
            raise HTTPException(404, "unknown process")
        if action == "kill":  # delayed so a master can finish answering the request that killed it
            threading.Timer(1.2 if sup.specs[name][0] == "master" else 0.4, sup.kill, args=(name,)).start()
            return {"kind": sup.specs[name][0], "alive": False, "pid": None}
        elif action == "start":
            sup.start(name)
        else:
            raise HTTPException(400, "bad action")
        return sup.status()[name]

    def shutdown(*_):
        for n in sup.specs:
            try:
                sup.kill(n)
            except Exception:
                pass
        os._exit(0)

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)
    print(f"MiniKube cluster started: {a.masters} masters, {a.workers} workers\n  dashboard → http://127.0.0.1:8000  (any master serves it)\n  logs      → {LOGS}")
    uvicorn.run(app, host="127.0.0.1", port=7000, log_level="warning")


if __name__ == "__main__":
    main()
