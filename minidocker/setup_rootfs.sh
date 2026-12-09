#!/usr/bin/env bash
# Downloads a tiny Alpine root filesystem used for real namespace isolation. Run once with network access.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)/rootfs"
ARCH="$(uname -m)"; case "$ARCH" in x86_64) A=x86_64;; aarch64) A=aarch64;; *) echo "unsupported arch $ARCH"; exit 1;; esac
URL="https://dl-cdn.alpinelinux.org/alpine/v3.20/releases/$A/alpine-minirootfs-3.20.3-$A.tar.gz"
mkdir -p "$DIR" && cd "$DIR"
echo "Downloading $URL"; curl -fsSL "$URL" | tar xz
mkdir -p proc sys dev tmp
echo "Root filesystem ready at $DIR"
