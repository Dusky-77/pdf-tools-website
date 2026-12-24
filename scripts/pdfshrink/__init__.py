"""pdfshrink: production PDF compression engine."""
from .core import compress, inspect_pdf, CompressOptions
from .profiles import PROFILES, get_profile
from .version import __version__

__all__ = [
    "__version__",
    "compress",
    "inspect_pdf",
    "CompressOptions",
    "PROFILES",
    "get_profile",
]
