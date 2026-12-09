"""Raft-lite leader election for the master tier.

Terms, randomised election timeouts, majority voting and leader heartbeats that also replicate the
cluster state to followers (so a newly elected master already has the deployments and containers).
"""
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, Dict

import httpx

HEARTBEAT = 0.8
TIMEOUT_RANGE = (2.5, 4.0)


class Election:
    def __init__(self, node_id: str, url: str, peers: Dict[str, str], get_snapshot: Callable,
                 apply_snapshot: Callable, on_leader: Callable, on_follower: Callable, emit: Callable):
        self.id, self.url, self.peers = node_id, url, peers
        self.get_snapshot, self.apply_snapshot = get_snapshot, apply_snapshot
        self.on_leader, self.on_follower, self.emit = on_leader, on_follower, emit
        self.term, self.role, self.voted_for = 0, "follower", None
        self.leader_id, self.leader_url = None, None
        self.lock = threading.RLock()
        self.peer_state = {pid: {"id": pid, "url": u, "last_ack": 0.0, "term": 0} for pid, u in peers.items()}
        self.pool = ThreadPoolExecutor(max_workers=max(2, len(peers) * 2))
        self._reset_deadline()
        self._stop = threading.Event()
        self.client = httpx.Client(timeout=0.8)

    # ------------------------------------------------------------------ helpers
    def _reset_deadline(self):
        self.deadline = time.time() + random.uniform(*TIMEOUT_RANGE)

    @property
    def is_leader(self):
        return self.role == "leader"

    def quorum(self):
        return (len(self.peers) + 1) // 2 + 1

    def start(self):
        if not self.peers:  # single-master mode
            self._become_leader()
        threading.Thread(target=self._loop, daemon=True).start()

    # ---------------------------------------------------------------- main loop
    def _loop(self):
        last_hb = 0.0
        while not self._stop.is_set():
            now = time.time()
            if self.role == "leader":
                if self.peers and now - last_hb >= HEARTBEAT:
                    last_hb = now
                    self._send_heartbeats()
            elif self.peers and now > self.deadline:
                self._run_election()
            time.sleep(0.1)

    def _post(self, url, path, body):
        try:
            r = self.client.post(url + path, json=body)
            return r.json() if r.status_code == 200 else None
        except Exception:
            return None

    def _send_heartbeats(self):
        snap = self.get_snapshot()
        body = {"term": self.term, "leader_id": self.id, "leader_url": self.url, "snapshot": snap}
        futures = {pid: self.pool.submit(self._post, u, "/raft/append", body) for pid, u in self.peers.items()}
        for pid, f in futures.items():
            res = f.result()
            if res:
                self.peer_state[pid].update(last_ack=time.time(), term=res["term"])
                if res["term"] > self.term:
                    self._step_down(res["term"])
                    return

    def _run_election(self):
        with self.lock:
            self.term += 1
            self.role, self.voted_for = "candidate", self.id
            term = self.term
            self._reset_deadline()
        self.emit("info", "election-started", f"{self.id} started an election for term {term}")
        body = {"term": term, "candidate_id": self.id, "candidate_url": self.url}
        futures = [self.pool.submit(self._post, u, "/raft/vote", body) for u in self.peers.values()]
        votes = 1
        for f in futures:
            res = f.result()
            if not res:
                continue
            if res["term"] > term:
                self._step_down(res["term"])
                return
            votes += 1 if res.get("granted") else 0
        with self.lock:
            if self.role == "candidate" and self.term == term and votes >= self.quorum():
                self._become_leader()
                self.emit("success", "leader-elected", f"{self.id} won the election for term {term} with {votes}/{len(self.peers) + 1} votes")
            elif self.role == "candidate":
                self.role = "follower"

    def _become_leader(self):
        self.role, self.leader_id, self.leader_url = "leader", self.id, self.url
        self.on_leader()

    def _step_down(self, term):
        with self.lock:
            was_leader = self.role == "leader"
            self.term, self.role, self.voted_for = term, "follower", None
            self._reset_deadline()
        if was_leader:
            self.on_follower()

    # --------------------------------------------------------------- RPC handlers
    def handle_vote(self, term, candidate_id, candidate_url):
        with self.lock:
            if term < self.term:
                return {"term": self.term, "granted": False}
            if term > self.term:
                was_leader = self.role == "leader"
                self.term, self.role, self.voted_for = term, "follower", None
                if was_leader:
                    self.on_follower()
            granted = self.voted_for in (None, candidate_id)
            if granted:
                self.voted_for = candidate_id
                self._reset_deadline()
            return {"term": self.term, "granted": granted}

    def handle_append(self, term, leader_id, leader_url, snapshot):
        with self.lock:
            if term < self.term:
                return {"term": self.term, "ok": False}
            was_leader = self.role == "leader"
            if term > self.term:
                self.term, self.voted_for = term, None
            self.role, self.leader_id, self.leader_url = "follower", leader_id, leader_url
            self._reset_deadline()
        if was_leader:
            self.on_follower()
        self.apply_snapshot(snapshot)
        return {"term": self.term, "ok": True, "id": self.id}

    def masters_view(self):
        now = time.time()
        out = [{"id": self.id, "url": self.url, "role": self.role, "term": self.term, "alive": True, "self": True}]
        for pid, p in self.peer_state.items():
            if self.role == "leader":
                alive, role = now - p["last_ack"] < 3, "follower"
            else:
                alive, role = pid == self.leader_id, "leader" if pid == self.leader_id else "follower"
                alive = alive or p["last_ack"] > 0
            out.append({"id": pid, "url": p["url"], "role": role if alive else "down", "term": p["term"] or self.term,
                        "alive": alive, "self": False})
        return out
