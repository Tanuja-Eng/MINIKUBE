import time

from master.election import Election


def make(node_id, peers=None):
    state = {"leader": False}
    e = Election(node_id, f"http://{node_id}", peers or {}, lambda: {}, lambda s: None,
                 lambda: state.update(leader=True), lambda: state.update(leader=False), lambda *a, **k: None)
    return e, state


def test_single_master_becomes_leader_immediately():
    e, st = make("m1")
    e.start()
    assert e.is_leader and st["leader"]


def test_vote_rules():
    e, _ = make("m1", {"m2": "http://m2", "m3": "http://m3"})
    assert e.handle_vote(1, "m2", "http://m2")["granted"]
    assert not e.handle_vote(1, "m3", "http://m3")["granted"]      # already voted this term
    assert e.handle_vote(2, "m3", "http://m3")["granted"]          # new term resets the vote
    assert not e.handle_vote(1, "m2", "http://m2")["granted"]      # stale term rejected


def test_append_from_higher_term_demotes_leader():
    e, st = make("m1")
    e.start()
    assert st["leader"]
    assert e.handle_append(5, "m2", "http://m2", {})["ok"]
    assert e.role == "follower" and e.leader_id == "m2" and not st["leader"]
