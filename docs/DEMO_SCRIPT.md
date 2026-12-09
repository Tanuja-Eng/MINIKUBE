# Demo script (about 6 minutes)

Start: `make run-root` (or `make run`) and open http://127.0.0.1:8000.

1. **Overview (30 s).** 3 masters, 3 workers. Point out the leader and the live topology.
2. **Deploy (60 s).** Containers → New deployment → *Web service* (4 replicas) → Deploy. Go back to Overview and watch
   squares appear across workers. Open Scheduler to show *why* each node was chosen (scores).
3. **OS isolation and limits (60 s).** Deploy *CPU stress* (0.5 CPU). Resource monitoring shows it capped at 50 %.
   Deploy *Memory hog* (32 MB): it gets OOM-killed and restarts with backoff. Inspect any container → Terminal →
   run `ps` (in real mode you see only the container's own PID namespace) and `hostname`.
4. **Scale (30 s).** Scale *web-app* to 8 with the + button; show the spread across nodes. Switch strategy to *binpack* and scale again to show the difference.
5. **Worker failure, the main demo (90 s).** Fault tolerance → Kill `worker-2`. Narrate the timeline: missed heartbeat
   (4 s), declared failed (8 s), affected containers identified, replacements scheduled, desired state restored.
   Overview shows the squares moving to the healthy workers.
6. **Leader failure (60 s).** Kill the leader master. The dashboard reconnects, a standby wins the election
   (term + 1) with the replicated state, and workers re-register with it.
7. **Restart the nodes** with the Start buttons and show them rejoin.

# Likely viva questions

- *What makes this a container and not just a process?* Namespaces (PID, mount, UTS, IPC, net) give it its own view; cgroups v2 limit what it may use; chroot gives it its own filesystem.
- *How are limits enforced?* `cpu.max` throttles CPU; `memory.max` triggers the OOM killer inside the cgroup (`memory.events` counts it).
- *How do you detect failures and avoid false positives?* Two thresholds (suspect then failed); heartbeat carries data, so one lost packet does not fail a node.
- *What if the worker comes back after its containers were rescheduled?* The heartbeat reply lists expected containers; unknown ones are stopped, avoiding duplicates.
- *Why is a majority needed for election?* Two candidates in the same term cannot both reach a majority, so there is at most one leader per term.
- *What consistency does the master state have?* The leader replicates snapshots every 0.8 s; an election loses at most that window, and workers' heartbeats repair container state afterwards.
- *Limits of the design?* Snapshot replication instead of a Raft log, HTTP instead of gRPC, no overlay networking between containers, single-host demo (workers are processes; use VMs for a multi-host run).
