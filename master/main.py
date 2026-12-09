"""Master node: FastAPI control plane + WebSocket feed + election + controller."""
import argparse
import asyncio
import os
import threading
import time

import httpx
import uvicorn
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from minidocker.config import DATA_DIR, ROOT
from .controller import Controller
from .election import Election
from .store import Store

DIST = os.path.join(ROOT, "dashboard", "dist")


class DeploymentIn(BaseModel):
    name: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,30}$")
    image: str = "busybox"
    command: str
    replicas: int = Field(1, ge=0, le=20)
    cpu: float = Field(0.25, gt=0, le=4)
    mem_mb: int = Field(64, ge=8, le=4096)


class ScaleIn(BaseModel):
    replicas: int = Field(ge=0, le=20)


class ExecIn(BaseModel):
    command: str


class StrategyIn(BaseModel):
    strategy: str


class Master:
    def __init__(self, node_id, host, port, peers, supervisor):
        self.id, self.supervisor = node_id, supervisor
        self.url = f"http://{host}:{port}"
        os.makedirs(DATA_DIR, exist_ok=True)
        self.store = Store(os.path.join(DATA_DIR, f"master-{node_id}.db"))
        self._event_seq = int(time.time() * 1000)
        self.controller = Controller(self.store, self.emit)
        self.election = Election(node_id, self.url, peers, self.store.snapshot, self.store.load_snapshot,
                                 self.controller.activate, self.controller.deactivate, self.emit)
        self.procs = {}
        self.started = time.time()

    def emit(self, level, kind, msg, **data):
        self._event_seq += 1
        self.store.add_event({"id": self._event_seq, "ts": time.time(), "level": level, "kind": kind,
                              "msg": msg, "master": self.id, **data})

    def start(self):
        self.election.start()
        threading.Thread(target=self.controller.run_forever, daemon=True).start()
        threading.Thread(target=self._poll_supervisor, daemon=True).start()

    def _poll_supervisor(self):
        with httpx.Client(timeout=1.0) as c:
            while True:
                try:
                    self.procs = c.get(f"{self.supervisor}/procs").json()
                except Exception:
                    self.procs = {}
                time.sleep(1.5)

    def view(self):
        v = self.controller.view()
        v.update(events=list(self.store.events)[-150:], masters=self.election.masters_view(), term=self.election.term,
                 role=self.election.role, leader_url=self.election.leader_url, master_id=self.id,
                 procs=self.procs, now=time.time(), uptime=time.time() - self.started)
        return v


def create_app(m: Master) -> FastAPI:
    app = FastAPI(title="MiniKube master", version="2.0.0")
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

    def leader_only():
        if not m.election.is_leader:
            raise HTTPException(421, detail={"leader_url": m.election.leader_url})

    @app.exception_handler(HTTPException)
    async def _h(_, exc):
        if exc.status_code == 421:  # flatten so workers can read leader_url directly
            return JSONResponse(exc.detail, status_code=421)
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code)

    # ---- cluster membership
    @app.post("/api/nodes/heartbeat")
    def heartbeat(hb: dict):
        leader_only()
        return m.controller.heartbeat(hb)

    @app.get("/api/whoami")
    def whoami():
        return {"id": m.id, "role": m.election.role, "leader_url": m.election.leader_url, "term": m.election.term}

    @app.get("/api/state")
    def state():
        return m.view()

    # ---- raft-lite RPCs
    @app.post("/raft/vote")
    def vote(b: dict):
        return m.election.handle_vote(b["term"], b["candidate_id"], b["candidate_url"])

    @app.post("/raft/append")
    def append(b: dict):
        return m.election.handle_append(b["term"], b["leader_id"], b["leader_url"], b["snapshot"])

    # ---- deployments & containers
    def guard(fn, *a):
        leader_only()
        try:
            return fn(*a)
        except KeyError as e:
            raise HTTPException(404, str(e).strip("'\""))
        except (ValueError, RuntimeError) as e:
            raise HTTPException(400, str(e))
        except httpx.HTTPError as e:
            raise HTTPException(502, f"worker unreachable: {e}")

    @app.post("/api/deployments")
    def create(d: DeploymentIn):
        return guard(m.controller.create_deployment, d.name, d.image, d.command, d.replicas, d.cpu, d.mem_mb)

    @app.post("/api/deployments/{name}/scale")
    def scale(name: str, b: ScaleIn):
        return guard(m.controller.scale, name, b.replicas) or {"ok": True}

    @app.post("/api/deployments/{name}/stop")
    def dep_stop(name: str):
        return guard(m.controller.pause, name, True) or {"ok": True}

    @app.post("/api/deployments/{name}/start")
    def dep_start(name: str):
        return guard(m.controller.pause, name, False) or {"ok": True}

    @app.delete("/api/deployments/{name}")
    def dep_delete(name: str):
        return guard(m.controller.delete_deployment, name) or {"ok": True}

    @app.delete("/api/containers/{cid}")
    def cont_delete(cid: str):
        return guard(m.controller.kill_container, cid) or {"ok": True}

    @app.get("/api/containers/{cid}/logs")
    def cont_logs(cid: str, tail: int = 200):
        return guard(lambda: m.controller.proxy(cid, "GET", "/logs", params={"tail": tail}))

    @app.post("/api/containers/{cid}/exec")
    def cont_exec(cid: str, b: ExecIn):
        return guard(lambda: m.controller.proxy(cid, "POST", "/exec", json={"command": b.command}))

    @app.post("/api/scheduler/strategy")
    def strategy(b: StrategyIn):
        from .scheduler import STRATEGIES
        if b.strategy not in STRATEGIES:
            raise HTTPException(400, "unknown strategy")
        m.controller.strategy = b.strategy
        m.emit("info", "strategy-changed", f"Scheduler strategy set to '{b.strategy}'")
        return {"ok": True}

    # ---- fault injection (needs the supervisor, which owns the processes)
    def chaos(kind, name, action):
        leader_only()
        label = "master leader" if kind == "master" and name == m.id else kind
        if action == "kill":
            m.emit("error", "chaos-kill", f"Fault injected: SIGKILL sent to {label} {name}", target=name)
        else:
            m.emit("info", "chaos-start", f"Starting {label} {name}", target=name)
        try:
            r = httpx.post(f"{m.supervisor}/procs/{name}/{action}", timeout=3)
            return r.json()
        except Exception as e:
            raise HTTPException(502, f"supervisor unreachable (start the cluster with scripts/run_cluster.py): {e}")

    @app.post("/api/chaos/{kind}/{name}/{action}")
    def chaos_route(kind: str, name: str, action: str):
        if kind not in ("node", "master") or action not in ("kill", "start"):
            raise HTTPException(400, "bad request")
        return chaos(kind, name, action)

    # ---- live feed
    @app.websocket("/ws")
    async def ws(sock: WebSocket):
        await sock.accept()
        try:
            while True:
                await sock.send_json(m.view())
                await asyncio.sleep(1.0)
        except (WebSocketDisconnect, RuntimeError):
            pass

    if os.path.isdir(DIST):
        app.mount("/", StaticFiles(directory=DIST, html=True), name="dashboard")
    return app


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", default="master-1")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--peers", default="", help="id=url,id=url of the other masters")
    ap.add_argument("--supervisor", default="http://127.0.0.1:7000")
    a = ap.parse_args()
    peers = dict(p.split("=", 1) for p in a.peers.split(",") if p)
    m = Master(a.id, a.host, a.port, peers, a.supervisor)
    app = create_app(m)
    m.start()
    uvicorn.run(app, host=a.host, port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
