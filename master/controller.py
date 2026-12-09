"""Cluster controller: node registry, failure detection, scheduling and the desired-state reconcile loop."""
import threading
import time
import uuid
from collections import deque

import httpx

from . import scheduler

SUSPECT_AFTER = 4.0   # seconds without heartbeat -> SUSPECT
FAIL_AFTER = 8.0      # seconds without heartbeat -> FAILED
ACTIVE = ("PENDING", "RUNNING")
TERMINAL_TTL = 150    # seconds a finished container stays visible


class Controller:
    def __init__(self, store, emit):
        self.store, self.emit = store, emit
        self.nodes = {}
        self.lock = threading.RLock()
        self.decisions = deque(maxlen=150)
        self.history = {"cluster": deque(maxlen=150), "nodes": {}}
        self.strategy = "balanced"
        self.active = False
        self.grace_until = 0.0
        self.recovery = None  # {"started": t, "node": id}
        self.http = httpx.Client(timeout=httpx.Timeout(2.5, connect=1.0))
        self._last_metrics = 0.0
        self._warned = set()

    # ----------------------------------------------------------------- lifecycle
    def activate(self):
        self.active, self.grace_until = True, time.time() + 9
        self.emit("info", "leader-active", "Controller activated: reconciling desired state")

    def deactivate(self):
        self.active = False

    def run_forever(self):
        while True:
            try:
                if self.active:
                    self.tick()
            except Exception as e:  # never let the loop die
                self.emit("error", "controller-error", f"controller error: {e!r}")
            time.sleep(1.0)

    # ---------------------------------------------------------------- heartbeats
    def heartbeat(self, hb: dict) -> dict:
        now = time.time()
        with self.lock:
            n = self.nodes.get(hb["id"])
            if n is None:
                self.emit("success", "node-joined", f"{hb['id']} joined the cluster ({hb['isolation']})", node=hb["id"])
                n = self.nodes[hb["id"]] = {"id": hb["id"], "first_seen": now, "hb_count": 0, "state": "ALIVE"}
            elif n["state"] != "ALIVE":
                self.emit("success", "node-recovered", f"{hb['id']} is back online", node=hb["id"])
                n["state"] = "ALIVE"
            n.update(url=hb["url"], last_seen=now, cpu_cap=hb["cpu_cap"], mem_cap_mb=hb["mem_cap_mb"], host=hb["host"],
                     isolation=hb["isolation"], uptime=hb["uptime"], reported=hb["containers"])
            n["hb_count"] += 1
            for rc in hb["containers"]:
                c = self.store.containers.get(rc["id"])
                if not c or c["node"] != hb["id"]:
                    continue
                if rc["status"] == "running" and c["status"] == "PENDING":
                    c["status"] = "RUNNING"
                    self.store.put_container(c)
                elif rc["status"] == "exited" and c["status"] == "RUNNING":
                    c.update(status="EXITED", reason=rc["reason"], exit_code=rc["exit_code"], finished=now)
                    self.store.put_container(c)
                    lvl = "error" if rc["reason"] != "Completed" else "info"
                    self.emit(lvl, "container-exited", f"{c['id']} on {hb['id']} exited: {rc['reason']}", container=c["id"], node=hb["id"])
            seen = {rc["id"] for rc in hb["containers"]}
            for c in list(self.store.containers.values()):  # node restarted quickly: its containers are gone
                if c["node"] == hb["id"] and c["status"] == "RUNNING" and c["id"] not in seen and now - c.get("started", now) > 5:
                    c.update(status="LOST", reason="missing on node", finished=now)
                    self.store.put_container(c)
                    self.emit("error", "containers-lost", f"{c['id']} is missing on {hb['id']}", node=hb["id"], count=1)
            keep = [c["id"] for c in self.store.containers.values() if c["node"] == hb["id"] and c["status"] in ACTIVE]
        return {"keep": keep}

    # ---------------------------------------------------------------- main tick
    def tick(self):
        now = time.time()
        self._detect_failures(now)
        self._reconcile(now)
        self._purge(now)
        if now - self._last_metrics >= 2:
            self._last_metrics = now
            self._record_metrics(now)
        self._check_recovery(now)

    def _detect_failures(self, now):
        if now < self.grace_until:
            return
        with self.lock:
            for n in self.nodes.values():
                age = now - n["last_seen"]
                if age > FAIL_AFTER and n["state"] != "FAILED":
                    n["state"] = "FAILED"
                    self.emit("error", "node-failed", f"{n['id']} declared FAILED: no heartbeat for {age:.1f}s", node=n["id"])
                    self._mark_lost(n["id"], f"node {n['id']} failed", now)
                elif SUSPECT_AFTER < age <= FAIL_AFTER and n["state"] == "ALIVE":
                    n["state"] = "SUSPECT"
                    self.emit("warning", "node-suspect", f"{n['id']} missed heartbeats ({age:.1f}s): marked SUSPECT", node=n["id"])
            for c in list(self.store.containers.values()):  # containers on nodes that never re-registered
                if c["status"] in ACTIVE and c["node"] and c["node"] not in self.nodes:
                    self._mark_lost(c["node"], f"node {c['node']} not found", now)

    def _mark_lost(self, node_id, why, now):
        lost = [c for c in self.store.containers.values() if c["node"] == node_id and c["status"] in ACTIVE]
        if not lost:
            return
        if not self.recovery:
            self.recovery = {"started": now, "node": node_id}
        for c in lost:
            c.update(status="LOST", reason=why, finished=now)
            self.store.put_container(c)
        names = ", ".join(c["id"] for c in lost)
        self.emit("error", "containers-lost", f"{len(lost)} container(s) lost with {node_id}: {names}", node=node_id, count=len(lost))

    def _check_recovery(self, now):
        r = self.recovery
        if not r or now - r["started"] < 1:
            return
        for d in self.store.deployments.values():
            running = [c for c in self.store.containers.values() if c["deployment"] == d["name"] and c["status"] == "RUNNING"]
            if len(running) < d["replicas"]:
                return
        took = now - r["started"]
        self.recovery = None
        self.emit("success", "recovery-complete", f"Desired state restored in {took:.1f}s after {r['node']} failed", seconds=round(took, 1))

    # ----------------------------------------------------------------- reconcile
    def _reconcile(self, now):
        for d in list(self.store.deployments.values()):
            conts = [c for c in self.store.containers.values() if c["deployment"] == d["name"]]
            active = [c for c in conts if c["status"] in ACTIVE]
            for c in [c for c in active if c["status"] == "PENDING" and not c["node"]]:
                self._place(c, c.get("origin", "scale-up"))
            deficit = d["replicas"] - len(active)
            if deficit > 0:
                ready = [c for c in conts if c["status"] in ("LOST", "EXITED") and not c.get("replaced")]
                ready.sort(key=lambda c: c.get("finished", 0))
                for _ in range(deficit):
                    old = None
                    for cand in ready:
                        backoff = 0 if cand["status"] == "LOST" else min(2 * (cand.get("restarts", 0) + 1), 20)
                        if now - cand.get("finished", 0) >= backoff:
                            old = cand
                            break
                    if old is None and ready:
                        break  # all candidates still in crash-loop backoff
                    if old:
                        ready.remove(old)
                    self._create(d, old, now)
            elif deficit < 0:
                victims = sorted(active, key=lambda c: (c["status"] == "RUNNING", c.get("created", 0)))[: -deficit]
                for c in reversed(victims):
                    self._terminate(c, "STOPPED", "scaled down")
                    self.emit("info", "scale-down", f"{c['id']} removed from {c['node'] or 'queue'} (scale down)", container=c["id"])

    def _create(self, d, old, now):
        origin = "scale-up"
        restarts = 0
        if old:
            old["replaced"] = True
            self.store.put_container(old)
            origin = "recovery" if old["status"] == "LOST" else "restart"
            restarts = old.get("restarts", 0) + (1 if origin == "restart" else 0)
        c = {"id": f"{d['name']}-{uuid.uuid4().hex[:5]}", "deployment": d["name"], "image": d["image"], "command": d["command"],
             "cpu": d["cpu"], "mem_mb": d["mem_mb"], "node": None, "status": "PENDING", "reason": "", "created": now,
             "origin": origin, "restarts": restarts, "replaces": old["id"] if old else None}
        self.store.put_container(c)
        self._place(c, origin)

    def candidates(self, req_cpu, req_mem):
        with self.lock:
            infos = [self._node_info(n) for n in self.nodes.values()]
        return scheduler.rank_nodes(infos, req_cpu, req_mem, self.strategy)

    def _place(self, c, origin):
        cands = self.candidates(c["cpu"], c["mem_mb"])
        decision = {"ts": time.time(), "container": c["id"], "deployment": c["deployment"], "origin": origin,
                    "strategy": self.strategy, "candidates": cands, "chosen": None}
        for cand in [x for x in cands if x["eligible"]]:
            node = self.nodes[cand["node"]]
            try:
                r = self.http.post(node["url"] + "/containers", json={"id": c["id"], "name": c["id"], "command": c["command"],
                                                                      "cpu": c["cpu"], "mem_mb": c["mem_mb"], "image": c["image"]})
                if r.status_code != 200:
                    raise RuntimeError(r.text[:120])
            except Exception as e:
                self.emit("warning", "placement-failed", f"could not start {c['id']} on {cand['node']}: {e}", node=cand["node"])
                continue
            c.update(node=cand["node"], status="RUNNING", reason="", started=time.time())
            self.store.put_container(c)
            decision["chosen"] = cand["node"]
            verb = {"recovery": "Recovered", "restart": "Restarted"}.get(origin, "Scheduled")
            src = f" (replacing {c['replaces']})" if c.get("replaces") else ""
            self.emit("success" if origin != "scale-up" else "info", f"container-{origin}",
                      f"{verb} {c['id']} on {cand['node']}{src} · score {cand['score']}", container=c["id"], node=cand["node"])
            break
        else:
            if c["id"] not in self._warned:
                self._warned.add(c["id"])
                self.emit("warning", "unschedulable", f"{c['id']} is pending: no node has {c['cpu']} CPU / {c['mem_mb']} MB free")
            c["reason"] = "no eligible node"
        self.decisions.append(decision)

    def _terminate(self, c, status, reason):
        node = self.nodes.get(c["node"]) if c["node"] else None
        if node and node["state"] != "FAILED":
            try:
                self.http.delete(node["url"] + f"/containers/{c['id']}")
            except Exception:
                pass
        c.update(status=status, reason=reason, finished=time.time(), replaced=True)
        self.store.put_container(c)

    def _purge(self, now):
        for c in list(self.store.containers.values()):
            if c["status"] not in ACTIVE and now - c.get("finished", now) > TERMINAL_TTL and c.get("replaced", True):
                self.store.del_container(c["id"])

    # --------------------------------------------------------------------- API
    def create_deployment(self, name, image, command, replicas, cpu, mem_mb):
        if name in self.store.deployments:
            raise ValueError(f"deployment '{name}' already exists")
        d = {"name": name, "image": image, "command": command, "replicas": replicas, "cpu": cpu, "mem_mb": mem_mb,
             "created": time.time(), "paused_replicas": None}
        self.store.put_deployment(d)
        self.emit("info", "deployment-created", f"Deployment '{name}' created: {replicas} × ({cpu} CPU, {mem_mb} MB)")
        return d

    def scale(self, name, replicas):
        d = self._dep(name)
        old, d["replicas"], d["paused_replicas"] = d["replicas"], replicas, None
        self.store.put_deployment(d)
        self.emit("info", "deployment-scaled", f"'{name}' scaled {old} → {replicas}")

    def pause(self, name, paused: bool):
        d = self._dep(name)
        if paused and d["replicas"] > 0:
            d["paused_replicas"], d["replicas"] = d["replicas"], 0
        elif not paused and d.get("paused_replicas"):
            d["replicas"], d["paused_replicas"] = d["paused_replicas"], None
        self.store.put_deployment(d)
        self.emit("info", "deployment-paused" if paused else "deployment-resumed", f"'{name}' {'stopped' if paused else 'started'}")

    def delete_deployment(self, name):
        self._dep(name)
        self.store.del_deployment(name)
        for c in [c for c in self.store.containers.values() if c["deployment"] == name]:
            if c["status"] in ACTIVE:
                self._terminate(c, "STOPPED", "deployment deleted")
            self.store.del_container(c["id"])
        self.emit("info", "deployment-deleted", f"Deployment '{name}' deleted")

    def kill_container(self, cid):
        c = self._cont(cid)
        self._terminate(c, "STOPPED", "deleted by user")
        c["replaced"] = False
        c["status"] = "EXITED" if self.store.deployments.get(c["deployment"]) else "STOPPED"
        c["restarts"] = -1  # user kill: replace immediately
        self.store.put_container(c)
        self.emit("warning", "container-killed", f"{cid} deleted by user; controller will replace it", container=cid)

    def proxy(self, cid, method, path, **kw):
        c = self._cont(cid)
        node = self.nodes.get(c["node"] or "")
        if not node or node["state"] == "FAILED":
            raise RuntimeError("container's node is unavailable")
        return self.http.request(method, node["url"] + f"/containers/{cid}{path}", **kw).json()

    def _dep(self, name):
        if name not in self.store.deployments:
            raise KeyError(f"no deployment '{name}'")
        return self.store.deployments[name]

    def _cont(self, cid):
        if cid not in self.store.containers:
            raise KeyError(f"no container '{cid}'")
        return self.store.containers[cid]

    # ----------------------------------------------------------------- metrics
    def _node_info(self, n):
        mine = [c for c in self.store.containers.values() if c["node"] == n["id"] and c["status"] in ACTIVE]
        live = {r["id"]: r for r in n.get("reported", [])}
        cpu = sum(live.get(c["id"], {}).get("cpu_pct", 0) for c in mine)
        mem = sum(live.get(c["id"], {}).get("mem_mb", 0) for c in mine)
        return {"id": n["id"], "state": n["state"], "cpu_cap": n["cpu_cap"], "mem_cap_mb": n["mem_cap_mb"],
                "reserved_cpu": sum(c["cpu"] for c in mine), "reserved_mem": sum(c["mem_mb"] for c in mine),
                "count": len(mine), "cpu_util": min(100.0, cpu / (n["cpu_cap"] * 100) * 100),
                "mem_util": min(100.0, mem / n["mem_cap_mb"] * 100), "mem_used_mb": mem}

    def _record_metrics(self, now):
        with self.lock:
            infos = [self._node_info(n) for n in self.nodes.values() if n["state"] != "FAILED"]
            for i in infos:
                self.history["nodes"].setdefault(i["id"], deque(maxlen=150)).append(
                    {"t": now, "cpu": round(i["cpu_util"], 1), "mem": round(i["mem_util"], 1), "containers": i["count"]})
            if infos:
                cap_c, cap_m = sum(i["cpu_cap"] for i in infos), sum(i["mem_cap_mb"] for i in infos)
                self.history["cluster"].append({
                    "t": now, "cpu": round(sum(i["cpu_util"] * i["cpu_cap"] for i in infos) / cap_c, 1),
                    "mem": round(sum(i["mem_used_mb"] for i in infos) / cap_m * 100, 1),
                    "containers": sum(i["count"] for i in infos)})

    def view(self):
        with self.lock:
            nodes = []
            for n in self.nodes.values():
                info = self._node_info(n)
                nodes.append({**info, "url": n["url"], "isolation": n["isolation"], "host": n["host"], "uptime": n["uptime"],
                              "last_seen": n["last_seen"], "hb_age": round(time.time() - n["last_seen"], 1), "hb_count": n["hb_count"]})
            live = {}
            for n in self.nodes.values():
                for r in n.get("reported", []):
                    live[r["id"]] = r
            conts = []
            for c in self.store.containers.values():
                r = live.get(c["id"], {}) if c["status"] == "RUNNING" else {}
                conts.append({**c, "cpu_pct": r.get("cpu_pct", 0), "mem_used": r.get("mem_mb", 0)})
            deps = []
            for d in self.store.deployments.values():
                mine = [c for c in conts if c["deployment"] == d["name"]]
                deps.append({**d, "ready": sum(1 for c in mine if c["status"] == "RUNNING"),
                             "pending": sum(1 for c in mine if c["status"] == "PENDING")})
            return {"nodes": sorted(nodes, key=lambda x: x["id"]), "containers": conts, "deployments": deps,
                    "decisions": list(self.decisions)[-60:], "strategy": self.strategy, "strategies": scheduler.STRATEGIES,
                    "history": {"cluster": list(self.history["cluster"]),
                                "nodes": {k: list(v) for k, v in self.history["nodes"].items()}},
                    "recovering": bool(self.recovery)}
