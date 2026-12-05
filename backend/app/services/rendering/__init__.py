"""ClipForge AI - Optimized Rendering & Resource Telemetry Package."""
from app.services.rendering.ffmpeg_optimizer import (
    build_decode_prefix,
    build_encode_args,
    check_keyframe_copy_eligible,
    detect_hardware_profile,
)
from app.services.rendering.perf_monitor import (
    capture_resource_snapshot,
    get_cpu_percent,
    get_gpu_utilization,
    get_ram_usage,
)

__all__ = [
    "build_decode_prefix",
    "build_encode_args",
    "capture_resource_snapshot",
    "check_keyframe_copy_eligible",
    "detect_hardware_profile",
    "get_cpu_percent",
    "get_gpu_utilization",
    "get_ram_usage",
]
