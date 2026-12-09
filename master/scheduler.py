"""Container placement: filters out ineligible nodes, then scores the rest using a chosen strategy."""
from typing import List

STRATEGIES = {
    "balanced": "Weighted score of free CPU, free memory, live utilisation and container count",
    "spread": "Always choose the node running the fewest containers",
    "binpack": "Fill the busiest node that still fits, keeping other nodes free",
}
MAX_PER_NODE = 12


def rank_nodes(nodes: List[dict], req_cpu: float, req_mem: int, strategy: str = "balanced") -> List[dict]:
    """`nodes` items: id, state, cpu_cap, mem_cap_mb, reserved_cpu, reserved_mem, count, cpu_util, mem_util.
    Returns one candidate dict per node, best first, each with eligibility, score and a human-readable reason."""
    out = []
    for n in nodes:
        free_cpu = n["cpu_cap"] - n["reserved_cpu"]
        free_mem = n["mem_cap_mb"] - n["reserved_mem"]
        reason = ""
        if n["state"] != "ALIVE":
            reason = f"node is {n['state'].lower()}"
        elif free_cpu < req_cpu - 1e-9:
            reason = f"only {free_cpu:.2f} CPU free"
        elif free_mem < req_mem:
            reason = f"only {free_mem} MB free"
        elif n["count"] >= MAX_PER_NODE:
            reason = "container limit reached"
        fc, fm = free_cpu / n["cpu_cap"], free_mem / n["mem_cap_mb"]
        if strategy == "spread":
            score = 1 - n["count"] / MAX_PER_NODE
        elif strategy == "binpack":
            score = 1 - (fc + fm) / 2
        else:
            score = 0.35 * fc + 0.35 * fm + 0.15 * (1 - n["cpu_util"] / 100) + 0.15 * (1 - n["count"] / MAX_PER_NODE)
        out.append({"node": n["id"], "eligible": not reason, "score": round(score, 3), "reason": reason,
                    "free_cpu": round(free_cpu, 2), "free_mem": int(free_mem), "count": n["count"]})
    out.sort(key=lambda c: (not c["eligible"], -c["score"], c["node"]))
    return out
