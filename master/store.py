"""SQLite-backed cluster state (deployments, containers, events) with an in-memory working copy."""
import json
import sqlite3
import threading
from collections import deque


class Store:
    def __init__(self, path: str):
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=OFF")
        for t in ("deployments", "containers", "events"):
            self.db.execute(f"CREATE TABLE IF NOT EXISTS {t} (id TEXT PRIMARY KEY, doc TEXT NOT NULL)")
        self.lock = threading.RLock()
        self.version = 0
        self.deployments, self.containers = {}, {}
        self.events = deque(maxlen=400)
        self._load()

    def _load(self):
        for t, target in (("deployments", self.deployments), ("containers", self.containers)):
            for _id, doc in self.db.execute(f"SELECT id, doc FROM {t}"):
                target[_id] = json.loads(doc)
        for (doc,) in self.db.execute("SELECT doc FROM events ORDER BY rowid DESC LIMIT 400"):
            self.events.appendleft(json.loads(doc))

    def _save(self, table, _id, doc):
        self.db.execute(f"INSERT OR REPLACE INTO {table} (id, doc) VALUES (?, ?)", (_id, json.dumps(doc)))
        self.db.commit()

    def put_deployment(self, d):
        with self.lock:
            self.deployments[d["name"]] = d
            self._save("deployments", d["name"], d)
            self.version += 1

    def del_deployment(self, name):
        with self.lock:
            self.deployments.pop(name, None)
            self.db.execute("DELETE FROM deployments WHERE id=?", (name,))
            self.db.commit()
            self.version += 1

    def put_container(self, c):
        with self.lock:
            self.containers[c["id"]] = c
            self._save("containers", c["id"], c)
            self.version += 1

    def del_container(self, cid):
        with self.lock:
            self.containers.pop(cid, None)
            self.db.execute("DELETE FROM containers WHERE id=?", (cid,))
            self.db.commit()
            self.version += 1

    def add_event(self, e):
        with self.lock:
            self.events.append(e)
            self._save("events", str(e["id"]), e)
            self.db.execute("DELETE FROM events WHERE rowid <= (SELECT MAX(rowid) FROM events) - 400")
            self.version += 1

    # --- replication (leader -> followers)
    def snapshot(self):
        with self.lock:
            return {"version": self.version, "deployments": list(self.deployments.values()),
                    "containers": list(self.containers.values()), "events": list(self.events)[-150:]}

    def load_snapshot(self, snap):
        with self.lock:
            if snap.get("version") == self.version:
                return
            self.deployments = {d["name"]: d for d in snap["deployments"]}
            self.containers = {c["id"]: c for c in snap["containers"]}
            self.events = deque(snap["events"], maxlen=400)
            for t in ("deployments", "containers", "events"):
                self.db.execute(f"DELETE FROM {t}")
            for d in self.deployments.values():
                self.db.execute("INSERT INTO deployments VALUES (?,?)", (d["name"], json.dumps(d)))
            for c in self.containers.values():
                self.db.execute("INSERT INTO containers VALUES (?,?)", (c["id"], json.dumps(c)))
            for e in self.events:
                self.db.execute("INSERT OR REPLACE INTO events VALUES (?,?)", (str(e["id"]), json.dumps(e)))
            self.db.commit()
            self.version = snap["version"]
