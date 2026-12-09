"""Original MiniDocker CLI:  python -m minidocker run --cpu 0.5 --mem 64 -- sh -c 'echo hi'"""
import argparse
import sys
import time
import uuid

from .container import ContainerManager


def main(argv=None):
    ap = argparse.ArgumentParser(prog="minidocker")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run", help="run a command in an isolated container (foreground)")
    r.add_argument("--name", default=None)
    r.add_argument("--cpu", type=float, default=0.5, help="CPU cores")
    r.add_argument("--mem", type=int, default=128, help="memory limit in MB")
    r.add_argument("command", nargs=argparse.REMAINDER)
    sub.add_parser("info", help="show isolation mode")
    a = ap.parse_args(argv)
    m = ContainerManager()
    if a.cmd == "info":
        print(f"isolation: {m.isolation}")
        return 0
    cmd = " ".join(a.command[1:] if a.command and a.command[0] == "--" else a.command)
    cid = a.name or "mini-" + uuid.uuid4().hex[:6]
    c = m.run(cid, cid, cmd, a.cpu, a.mem)
    print(f"[minidocker] {cid} started ({m.isolation}), pid={c.pid}")
    seen = 0
    try:
        while c.proc.poll() is None:
            lines = m.logs(cid, 1000)
            if lines[seen:]:
                print("\n".join(lines[seen:]))
            seen = len(lines)
            time.sleep(0.3)
    except KeyboardInterrupt:
        m.stop(cid)
    lines = m.logs(cid, 1000)
    if lines[seen:]:
        print("\n".join(lines[seen:]))
    m._refresh(c)
    print(f"[minidocker] exited: {c.reason} (code {c.exit_code})")
    m.remove(cid)
    return c.exit_code or 0


if __name__ == "__main__":
    sys.exit(main())
