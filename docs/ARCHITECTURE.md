# Architecture

## Components

**MiniDocker (`minidocker/`)** starts a container as `unshare --pid --fork --mount --uts --ipc --net chroot <rootfs> sh -c <cmd>`.
Before `exec`, the child writes its own PID into `/sys/fs/cgroup/minikube/<id>/cgroup.procs`, so every descendant
is inside the cgroup from the first instruction. Limits: `cpu.max = <cores × 100000> 100000`, `memory.max`,
`memory.swap.max = 0`, `memory.oom.group = 1`. CPU % comes from `cpu.stat usage_usec` deltas; memory from `memory.current`;
`memory.events` tells us whether an exit was an OOM kill.

**Worker agent (`worker/agent.py`)** wraps MiniDocker in a FastAPI service and runs a heartbeat thread. Each heartbeat
(every 2 s) carries host metrics (psutil) and the status and live usage of every container. The response lists the
container IDs the master expects on this node, so a worker that was partitioned and then returns stops containers
that were already rescheduled elsewhere.

**Master (`master/`)**
- `store.py` keeps deployments, containers and events in memory with write-through to SQLite.
- `controller.py` holds node state and runs a 1 s reconcile loop (only on the leader).
- `scheduler.py` filters and scores candidate nodes.
- `election.py` is a Raft-style election and replication layer.
- `main.py` exposes REST, a WebSocket feed and the fault-injection endpoints.

**Supervisor (`scripts/run_cluster.py`)** owns the processes. Fault injection calls it to `SIGKILL` a process group,
which really kills the worker together with its containers.

## Reconcile loop (desired state vs actual state)

Every second the leader:
1. marks nodes `SUSPECT` (> 4 s silent) or `FAILED` (> 8 s) and marks their containers `LOST`;
2. for each deployment compares `replicas` with the number of `PENDING` or `RUNNING` containers;
3. creates the missing ones via the scheduler (reason: `scale-up`, `recovery` or `restart`) or removes extras;
4. purges old finished containers and records metric history.

Scaling, node-failure recovery, crash restarts and manual deletion are all the same mechanism.
Crashed containers (e.g. OOM-killed) restart with backoff `min(2 × (restarts + 1), 20) s`.

## Scheduler

Filter: node must be `ALIVE`, have the requested CPU and memory unreserved, and be below the per-node container limit.
Score (balanced) `= 0.35·freeCPU + 0.35·freeMem + 0.15·(1 − liveCPU) + 0.15·(1 − count/limit)`.
`spread` picks the fewest containers; `binpack` picks the fullest node that still fits. Every decision stores all
candidates, scores and exclusion reasons (shown on the Scheduler page).

## Leader election (Raft-style)

- Roles: follower, candidate, leader; each has a `term`.
- A follower that hears nothing for a random 2.5 to 4 s becomes a candidate, increments the term, votes for itself and
  requests votes. One vote per term; a majority (2 of 3) wins.
- The leader sends `append` RPCs every 0.8 s carrying a snapshot of deployments, containers and events, so standbys are
  always warm. A node that sees a higher term steps down.
- Workers send heartbeats to any master; a non-leader answers `421` with the leader's URL.
- A newly elected leader waits 9 s before declaring unseen nodes failed, giving workers time to re-register.

Scope note: this is a simplified Raft (state is replicated as periodic snapshots, not a log with commit indexes),
which is enough to demonstrate election, term handling, split-brain avoidance by majority, and fast failover.

## Failure scenarios covered

| Failure | Detection | Recovery |
|---|---|---|
| Worker dies | no heartbeat 4 s / 8 s | containers marked LOST, rescheduled on healthy workers |
| Worker restarts quickly | container missing in heartbeat | marked LOST, rescheduled |
| Container crashes / OOM | worker reports `exited` | restart with backoff, restart counter increments |
| Leader master dies | followers' election timeout | majority vote, new leader resumes from replicated state |
| No node has capacity | scheduler excludes all | container stays PENDING, retried every second |
