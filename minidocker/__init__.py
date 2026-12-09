"""MiniDocker: a small container runtime built on Linux namespaces and cgroups v2."""
from .container import ContainerManager, Container

__all__ = ["ContainerManager", "Container"]
__version__ = "2.0.0"
