"""Linux namespace isolation (PID, mount, UTS, IPC, network) + chroot into a root filesystem."""
import os
import platform
import shutil

from .cgroups import available as cgroups_available
from .config import ROOTFS


def native_supported(rootfs: str = ROOTFS) -> bool:
    """True when we can do real isolation: Linux, root, util-linux, cgroups v2 and a rootfs."""
    return (
        platform.system() == "Linux"
        and os.geteuid() == 0
        and shutil.which("unshare") is not None
        and cgroups_available()
        and os.path.isfile(os.path.join(rootfs, "bin", "sh"))
    )


def isolated_command(command: str, hostname: str, rootfs: str = ROOTFS, network: bool = True) -> list:
    """Wrap `command` so it runs in fresh namespaces, chrooted into `rootfs`."""
    flags = ["--pid", "--fork", "--mount", "--uts", "--ipc", f"--mount-proc={rootfs}/proc"]
    if network:
        flags.append("--net")
    inner = f"hostname {hostname} 2>/dev/null; {command}"
    return ["unshare", *flags, "chroot", rootfs, "/bin/sh", "-c", inner]
