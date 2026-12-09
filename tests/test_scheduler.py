from master.scheduler import rank_nodes


def node(id, state="ALIVE", reserved_cpu=0.0, reserved_mem=0, count=0, cpu_util=0.0):
    return {"id": id, "state": state, "cpu_cap": 2.0, "mem_cap_mb": 1024, "reserved_cpu": reserved_cpu,
            "reserved_mem": reserved_mem, "count": count, "cpu_util": cpu_util, "mem_util": 0}


def test_failed_and_suspect_nodes_are_excluded():
    r = rank_nodes([node("a", "FAILED"), node("b", "SUSPECT"), node("c")], 0.25, 64)
    assert [c["node"] for c in r if c["eligible"]] == ["c"]


def test_insufficient_resources_excluded_with_reason():
    r = rank_nodes([node("a", reserved_cpu=1.9), node("b", reserved_mem=1000)], 0.25, 64)
    assert not any(c["eligible"] for c in r)
    assert "CPU" in r[0]["reason"] or "MB" in r[0]["reason"]


def test_balanced_prefers_emptier_node():
    r = rank_nodes([node("busy", reserved_cpu=1.0, reserved_mem=512, count=4), node("idle")], 0.25, 64)
    assert r[0]["node"] == "idle"


def test_binpack_prefers_fuller_node():
    r = rank_nodes([node("busy", reserved_cpu=1.0, reserved_mem=512, count=4), node("idle")], 0.25, 64, "binpack")
    assert r[0]["node"] == "busy"


def test_spread_uses_fewest_containers():
    r = rank_nodes([node("a", count=3), node("b", count=1), node("c", count=2)], 0.25, 64, "spread")
    assert r[0]["node"] == "b"
