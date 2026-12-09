import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOTFS = os.environ.get("MINIDOCKER_ROOTFS", os.path.join(ROOT, "minidocker", "rootfs"))
DATA_DIR = os.environ.get("MINIKUBE_DATA", os.path.join(ROOT, "data"))
