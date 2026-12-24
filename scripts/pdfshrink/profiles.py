from __future__ import annotations
from dataclasses import dataclass
from typing import Optional

@dataclass(frozen=True)
class Profile:
    name: str
    description: str
    object_streams: str
    recompress_flate: bool
    compression_level: int
    linearize: bool
    strip_metadata: bool
    strip_attachments: bool
    optimize_images: bool
    jpeg_quality: Optional[int]
    max_image_dpi: Optional[int]
    grayscale: bool
    use_ghostscript: bool
    gs_preset: Optional[str]
    jbig2_lossy: bool

PROFILES: dict[str, Profile] = {
    "lossless": Profile(
        name="lossless",
        description="Object streams, Flate retune, dedupe, no image recompress",
        object_streams="generate",
        recompress_flate=True,
        compression_level=9,
        linearize=False,
        strip_metadata=False,
        strip_attachments=False,
        optimize_images=False,
        jpeg_quality=None,
        max_image_dpi=None,
        grayscale=False,
        use_ghostscript=False,
        gs_preset=None,
        jbig2_lossy=False,
    ),
    "balanced": Profile(
        name="balanced",
        description="Lossless structure + mild JPEG recompress / DPI cap",
        object_streams="generate",
        recompress_flate=True,
        compression_level=9,
        linearize=False,
        strip_metadata=False,
        strip_attachments=False,
        optimize_images=True,
        jpeg_quality=82,
        max_image_dpi=150,
        grayscale=False,
        use_ghostscript=False,
        gs_preset=None,
        jbig2_lossy=False,
    ),
    "aggressive": Profile(
        name="aggressive",
        description="Ghostscript ebook-class downsample + structure pass",
        object_streams="generate",
        recompress_flate=True,
        compression_level=9,
        linearize=False,
        strip_metadata=True,
        strip_attachments=True,
        optimize_images=True,
        jpeg_quality=70,
        max_image_dpi=120,
        grayscale=False,
        use_ghostscript=True,
        gs_preset="ebook",
        jbig2_lossy=False,
    ),
    "screen": Profile(
        name="screen",
        description="Ghostscript /screen (72 dpi class) for on-screen reading",
        object_streams="generate",
        recompress_flate=True,
        compression_level=9,
        linearize=False,
        strip_metadata=True,
        strip_attachments=True,
        optimize_images=True,
        jpeg_quality=60,
        max_image_dpi=72,
        grayscale=False,
        use_ghostscript=True,
        gs_preset="screen",
        jbig2_lossy=False,
    ),
    "printer": Profile(
        name="printer",
        description="Ghostscript /printer (300 dpi) for print-quality shrink",
        object_streams="generate",
        recompress_flate=True,
        compression_level=9,
        linearize=False,
        strip_metadata=False,
        strip_attachments=False,
        optimize_images=True,
        jpeg_quality=85,
        max_image_dpi=300,
        grayscale=False,
        use_ghostscript=True,
        gs_preset="printer",
        jbig2_lossy=False,
    ),
}

def get_profile(name: str) -> Profile:
    key = name.lower().strip()
    if key not in PROFILES:
        raise ValueError(f"Unknown profile '{name}'. Available: {', '.join(sorted(PROFILES))}")
    return PROFILES[key]
