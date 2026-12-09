from master.store import Store


def test_persistence_and_snapshot_replication(tmp_path):
    a = Store(str(tmp_path / "a.db"))
    a.put_deployment({"name": "web", "replicas": 2})
    a.put_container({"id": "web-1", "deployment": "web", "status": "RUNNING"})
    a.add_event({"id": 1, "ts": 0, "msg": "hello"})
    assert "web" in Store(str(tmp_path / "a.db")).deployments  # survives restart

    b = Store(str(tmp_path / "b.db"))
    b.load_snapshot(a.snapshot())
    assert b.containers["web-1"]["status"] == "RUNNING" and b.version == a.version
