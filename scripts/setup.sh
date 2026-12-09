#!/usr/bin/env bash
# One-shot setup on Ubuntu: Python deps, dashboard build, optional rootfs.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 -m pip install -r requirements.txt
if [ ! -d dashboard/dist ]; then (cd dashboard && npm install && npm run build); fi
if [ "${1:-}" = "--rootfs" ]; then ./minidocker/setup_rootfs.sh; fi
echo "Done. Start the cluster with:  make run   (or: make run-root for real isolation)"
