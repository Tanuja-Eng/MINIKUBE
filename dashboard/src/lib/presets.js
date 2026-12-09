export const PRESETS = [
  { name: "web-app", label: "Web service", desc: "Serves a request every second and logs it. Good for watching scheduling and recovery.",
    command: 'i=0; while :; do i=$((i+1)); echo "$(date +%T) GET /index.html 200 request #$i"; sleep 1; done', replicas: 4, cpu: 0.25, mem_mb: 64 },
  { name: "cpu-stress", label: "CPU stress", desc: "Spins a busy loop. The CPU limit (cgroup cpu.max) caps it at the requested cores.",
    command: "while :; do :; done", replicas: 1, cpu: 0.5, mem_mb: 32 },
  { name: "mem-hog", label: "Memory hog", desc: "Keeps doubling a string until it hits the memory limit and is OOM-killed, then restarts with backoff.",
    command: 'a=x; while :; do a="$a$a"; done', replicas: 1, cpu: 0.25, mem_mb: 32 },
  { name: "queue-worker", label: "Queue worker", desc: "Processes a fake job every two seconds.",
    command: 'n=0; while :; do n=$((n+1)); echo "$(date +%T) processed job $n"; sleep 2; done', replicas: 3, cpu: 0.25, mem_mb: 48 },
];
