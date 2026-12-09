# MiniKube

**A distributed container orchestration platform with OS-level isolation, fault tolerance and a real-time dashboard.**

MiniKube extends our MiniDocker runtime into a small Kubernetes-style system. A tier of master nodes
schedules containers onto worker nodes, watches their health, recovers from failures automatically and
elects a new leader when the active master dies. Everything is visible in a live React dashboard.

```
            React dashboard  ◄── WebSocket (1 s) ──┐
                                                   │
  ┌──────────── MASTER TIER (leader election, state replication) ───────────┐
  │  master-1 ◄──── append / vote RPCs ────► master-2 ◄────► master-3       │
  │  leader runs: API · scheduler · reconcile loop · failure detector        │
  └───────────────┬──────────────────────┬──────────────────────┬───────────┘
        heartbeats│ (2 s)      container │ commands (HTTP)      │
          ┌───────▼──────┐       ┌───────▼──────┐       ┌───────▼──────┐
          │   worker-1   │       │   worker-2   │       │   worker-3   │
          │ agent + MiniDocker │ │ agent + MiniDocker │ │ agent + MiniDocker │
          │ namespaces · cgroups v2 · psutil metrics │ ...
          └──────────────┘       └──────────────┘       └──────────────┘
```

## Quick start (Ubuntu / Linux)

```bash
./scripts/setup.sh              # Python deps + dashboard build
make run                        # 3 masters + 3 workers + supervisor
# open http://127.0.0.1:8000
```

`make run` works without root in **dev mode**: every container is a real OS process with an `RLIMIT_AS`
memory cap, but without namespaces and cgroups. For the full OS-level isolation:

```bash
./scripts/setup.sh --rootfs     # downloads a ~3 MB Alpine root filesystem
make run-root                   # sudo: real namespaces + cgroups v2
```

The dashboard badge on each node shows which mode it is running in (**namespaces + cgroups v2** or **dev mode**).

Frontend development: `cd dashboard && npm run dev` (http://localhost:5173, talks to the masters on ports 8000 to 8002).

## What is implemented

| Requirement | Where |
|---|---|
| Container create / run / stop / delete / exec / logs | `minidocker/container.py` |
| PID, mount, UTS, IPC, network namespaces + chroot | `minidocker/namespaces.py` |
| cgroups v2 CPU (`cpu.max`) and memory (`memory.max`, OOM kill) limits | `minidocker/cgroups.py` |
| Master and worker architecture, registration | `master/main.py`, `worker/agent.py` |
| Scheduler (balanced, spread, bin-pack) with recorded decisions | `master/scheduler.py` |
| Heartbeats, suspect and failed detection (4 s / 8 s) | `master/controller.py` |
| Automatic recovery to the desired replica count | `master/controller.py` (reconcile loop) |
| Scaling, stop / start, crash-loop restart with backoff | `master/controller.py` |
| Leader election (Raft-style terms, votes, state replication) | `master/election.py` |
| SQLite persistence and replication to standby masters | `master/store.py` |
| Real host and container metrics (psutil, cgroup counters) | `worker/agent.py`, `minidocker/container.py` |
| Dashboard: 7 pages, live charts, topology, fault simulator | `dashboard/` |

## Dashboard pages

1. **Cluster overview**: stat cards, live topology map (masters, workers, every container), load charts, activity.
2. **Nodes**: heartbeat age, reserved vs allocatable CPU and memory, host metrics, containers on each node.
3. **Containers**: create, scale, stop, start and delete deployments; inspect any container (logs, terminal, details).
4. **Resource monitoring**: CPU and memory history per node or cluster, node comparison, busiest containers.
5. **Scheduler**: switch strategy live, workload distribution, every decision with each node's score and exclusion reason.
6. **Logs and events**: filterable event timeline and live container log tail.
7. **Fault tolerance**: kill and restart workers or masters (real `SIGKILL`) and watch a step-by-step recovery timeline.

## Running the tests

```bash
make test        # 13 tests: scheduler, controller recovery, store replication, election rules
```

## Project layout

```
minidocker/   container runtime (namespaces, cgroups v2, lifecycle, CLI)
worker/       worker agent (container API + heartbeat sender)
master/       control plane (API, scheduler, controller, election, store)
dashboard/    React + Tailwind + Recharts UI (pre-built into dashboard/dist)
scripts/      run_cluster.py supervisor, setup helpers
tests/        pytest suite
docs/         architecture notes, demo script, viva questions
```

The original MiniDocker CLI still works: `python -m minidocker run --cpu 0.5 --mem 64 -- sh -c 'echo hi'`.

## Notes

- **Root and virtualenvs:** `sudo` does not see packages installed with `pip install --user`. Use a venv and run
  `sudo ./venv/bin/python scripts/run_cluster.py`, or install the requirements system-wide.
- **Real multi-machine run:** start masters and workers by hand on separate VMs, for example
  `python -m master.main --id master-1 --host 10.0.0.1 --port 8000 --peers master-2=http://10.0.0.2:8000,master-3=http://10.0.0.3:8000`
  and `python -m worker.agent --id worker-1 --host 10.0.0.4 --port 9001 --masters http://10.0.0.1:8000,http://10.0.0.2:8000,http://10.0.0.3:8000`.
  The fault-injection buttons need the supervisor on each machine; on a single machine `run_cluster.py` handles it.
- **Ports:** masters 8000 to 8002, workers 9001 to 9003, supervisor 7000.
