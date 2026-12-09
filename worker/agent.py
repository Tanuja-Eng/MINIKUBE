"""Worker node agent: runs containers via MiniDocker, exposes an API, sends heartbeats to the master."""
import argparse
import os
import signal
import threading
import time
from typing import List, Optional

import httpx
import psutil
import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from minidocker import ContainerManager
from minidocker.config import DATA_DIR

HEARTBEAT_INTERVAL = 2.0


class RunRequest(BaseModel):
    id: str
    name: str
    command: str
    cpu: float = 0.5
    mem_mb: int = 128
    image: str = "busybox"


class ExecRequest(BaseModel):
    command: str


class Agent:
    def __init__(self, node_id: str, host: str, port: int, masters: List[str], cpu_cap: float, mem_cap_mb: int):
        self.id, self.host, self.port = node_id, host, port
        self.url = f"http://{host}:{port}"
        self.masters, self.cpu_cap, self.mem_cap_mb = masters, cpu_cap, mem_cap_mb
        self.leader: Optional[str] = None
        self.mgr = ContainerManager(data_dir=os.path.join(DATA_DIR, node_id))
        self.started = time.time()
        self.hb_ok = 0
        self.stop_flag = threading.Event()
        psutil.cpu_percent(interval=None)

    def host_metrics(self) -> dict:
        vm, disk, net = psutil.virtual_memory(), psutil.disk_usage("/"), psutil.net_io_counters()
        return {"cpu": psutil.cpu_percent(interval=None), "mem": vm.percent, "mem_total_mb": round(vm.total / 1048576),
                "mem_used_mb": round(vm.used / 1048576), "cores": psutil.cpu_count(), "load": os.getloadavg()[0],
                "disk": disk.percent, "net_sent_mb": round(net.bytes_sent / 1048576, 1),
                "net_recv_mb": round(net.bytes_recv / 1048576, 1), "procs": len(psutil.pids())}

    def heartbeat_payload(self) -> dict:
        return {"id": self.id, "url": self.url, "cpu_cap": self.cpu_cap, "mem_cap_mb": self.mem_cap_mb,
                "isolation": self.mgr.isolation, "uptime": time.time() - self.started,
                "host": self.host_metrics(), "containers": self.mgr.list()}

    def heartbeat_loop(self):
        with httpx.Client(timeout=1.5) as client:
            idx = 0
            while not self.stop_flag.is_set():
                target = self.leader or self.masters[idx % len(self.masters)]
                try:
                    r = client.post(f"{target}/api/nodes/heartbeat", json=self.heartbeat_payload())
                    if r.status_code == 200:
                        self.leader, self.hb_ok = target, self.hb_ok + 1
                        self._cleanup_orphans(set(r.json().get("keep", [])))
                    elif r.status_code == 421:  # not the leader
                        self.leader = r.json().get("leader_url")
                        if not self.leader:
                            idx += 1
                    else:
                        self.leader, idx = None, idx + 1
                except Exception:
                    self.leader, idx = None, idx + 1
                self.stop_flag.wait(HEARTBEAT_INTERVAL if self.leader else 0.5)

    def _cleanup_orphans(self, keep: set):
        """Containers the master no longer tracks (already rescheduled elsewhere) are stopped."""
        now = time.time()
        for c in self.mgr.list():
            if c["id"] not in keep and now - c["started_at"] > 20:
                self.mgr.remove(c["id"])


def create_app(agent: Agent) -> FastAPI:
    app = FastAPI(title=f"MiniKube worker {agent.id}")

    @app.get("/health")
    def health():
        return {"id": agent.id, "ok": True, "isolation": agent.mgr.isolation}

    @app.get("/metrics")
    def metrics():
        return {**agent.host_metrics(), "per_cpu": psutil.cpu_percent(percpu=True)}

    @app.post("/containers")
    def run(req: RunRequest):
        try:
            c = agent.mgr.run(req.id, req.name, req.command, req.cpu, req.mem_mb, req.image)
        except ValueError as e:
            raise HTTPException(409, str(e))
        except Exception as e:
            raise HTTPException(500, f"failed to start container: {e}")
        return {"id": c.id, "pid": c.pid, "isolation": agent.mgr.isolation}

    @app.delete("/containers/{cid}")
    def remove(cid: str):
        agent.mgr.remove(cid)
        return {"ok": True}

    @app.post("/containers/{cid}/stop")
    def stop(cid: str):
        agent.mgr.stop(cid)
        return {"ok": True}

    @app.get("/containers/{cid}/logs")
    def logs(cid: str, tail: int = 200):
        return {"lines": agent.mgr.logs(cid, tail)}

    @app.post("/containers/{cid}/exec")
    def exec_(cid: str, req: ExecRequest):
        try:
            return agent.mgr.exec(cid, req.command)
        except KeyError:
            raise HTTPException(404, "no such container")

    return app


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", required=True)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, required=True)
    ap.add_argument("--masters", required=True, help="comma separated master URLs")
    ap.add_argument("--cpu", type=float, default=2.0, help="allocatable CPU cores")
    ap.add_argument("--mem", type=int, default=1024, help="allocatable memory in MB")
    a = ap.parse_args()
    agent = Agent(a.id, a.host, a.port, a.masters.split(","), a.cpu, a.mem)
    signal.signal(signal.SIGTERM, lambda *_: (agent.stop_flag.set(), agent.mgr.stop_all(), os._exit(0)))
    threading.Thread(target=agent.heartbeat_loop, daemon=True).start()
    try:
        uvicorn.run(create_app(agent), host=a.host, port=a.port, log_level="warning")
    finally:
        agent.mgr.stop_all()


if __name__ == "__main__":
    main()
