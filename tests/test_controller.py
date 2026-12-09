"""Failure detection and recovery, with HTTP calls to workers replaced by a fake."""
import time

import pytest

from master.controller import Controller, FAIL_AFTER
from master.store import Store


class FakeResp:
    status_code, text = 200, ""

    def json(self):
        return {}


class FakeHttp:
    def __init__(self):
        self.started = []

    def post(self, url, json=None, **kw):
        self.started.append((url, json["id"]))
        return FakeResp()

    def delete(self, *a, **kw):
        return FakeResp()


@pytest.fixture
def ctl(tmp_path):
    events = []
    c = Controller(Store(str(tmp_path / "t.db")), lambda lvl, kind, msg, **d: events.append((kind, msg)))
    c.http, c.events, c.active = FakeHttp(), events, True
    return c


def hb(ctl, node, containers=()):
    ctl.heartbeat({"id": node, "url": f"http://{node}", "cpu_cap": 2.0, "mem_cap_mb": 1024, "isolation": "test", "uptime": 1,
                   "host": {"cpu": 1, "mem": 1}, "containers": list(containers)})


def test_replicas_are_created_and_spread(ctl):
    for n in ("w1", "w2", "w3"):
        hb(ctl, n)
    ctl.create_deployment("web", "busybox", "sleep 99", 6, 0.25, 64)
    ctl.tick()
    per = {}
    for c in ctl.store.containers.values():
        per[c["node"]] = per.get(c["node"], 0) + 1
    assert per == {"w1": 2, "w2": 2, "w3": 2}


def test_node_failure_reschedules_containers_on_healthy_nodes(ctl):
    for n in ("w1", "w2", "w3"):
        hb(ctl, n)
    ctl.create_deployment("web", "busybox", "sleep 99", 6, 0.25, 64)
    ctl.tick()
    ctl.nodes["w2"]["last_seen"] = time.time() - FAIL_AFTER - 1   # w2 stops heartbeating
    for n in ("w1", "w3"):
        hb(ctl, n)
    ctl.tick()
    running = [c for c in ctl.store.containers.values() if c["status"] == "RUNNING"]
    assert len(running) == 6 and all(c["node"] in ("w1", "w3") for c in running)
    assert ctl.nodes["w2"]["state"] == "FAILED"
    assert any(k == "container-recovery" for k, _ in ctl.events)


def test_scale_down_and_up(ctl):
    hb(ctl, "w1")
    ctl.create_deployment("web", "busybox", "sleep 99", 4, 0.25, 64)
    ctl.tick()
    ctl.scale("web", 2)
    ctl.tick()
    assert sum(1 for c in ctl.store.containers.values() if c["status"] == "RUNNING") == 2


def test_unschedulable_stays_pending(ctl):
    hb(ctl, "w1")
    ctl.create_deployment("big", "busybox", "sleep 99", 1, 4.0, 64)  # more CPU than any node has
    ctl.tick()
    assert [c["status"] for c in ctl.store.containers.values()] == ["PENDING"]
