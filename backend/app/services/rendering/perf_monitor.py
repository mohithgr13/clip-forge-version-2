"""ClipForge AI - Lightweight Host CPU, GPU, and RAM Resource Monitor."""
from __future__ import annotations

import ctypes
import subprocess
import threading
import time
from typing import Any, Dict, Optional

_cpu_lock = threading.Lock()
_prev_idle: Optional[int] = None
_prev_total: Optional[int] = None


class _FILETIME(ctypes.Structure):
    _fields_ = [("dwLowDateTime", ctypes.c_ulong), ("dwHighDateTime", ctypes.c_ulong)]


class _MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def _ft_to_int(ft: _FILETIME) -> int:
    return (ft.dwHighDateTime << 32) | ft.dwLowDateTime


def get_ram_usage() -> Dict[str, float]:
    """Read host physical RAM utilization cleanly with zero external packages."""
    try:
        mem = _MEMORYSTATUSEX()
        mem.dwLength = ctypes.sizeof(mem)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(mem)):
            total_mb = round(mem.ullTotalPhys / (1024.0 * 1024.0), 1)
            avail_mb = round(mem.ullAvailPhys / (1024.0 * 1024.0), 1)
            used_mb = round(max(0.0, total_mb - avail_mb), 1)
            pct = round((used_mb / max(1.0, total_mb)) * 100.0, 1)
            return {
                "ram_used_mb": used_mb,
                "ram_total_mb": total_mb,
                "ram_avail_mb": avail_mb,
                "ram_percent": pct,
            }
    except Exception:
        pass
    try:
        import psutil
        vm = psutil.virtual_memory()
        return {
            "ram_used_mb": round((vm.total - vm.available) / (1024.0 * 1024.0), 1),
            "ram_total_mb": round(vm.total / (1024.0 * 1024.0), 1),
            "ram_avail_mb": round(vm.available / (1024.0 * 1024.0), 1),
            "ram_percent": round(float(vm.percent), 1),
        }
    except Exception:
        return {"ram_used_mb": 0.0, "ram_total_mb": 0.0, "ram_avail_mb": 0.0, "ram_percent": 0.0}


def get_cpu_percent() -> float:
    """Measure real host CPU utilization percent via Win32 GetSystemTimes delta."""
    global _prev_idle, _prev_total
    try:
        idle = _FILETIME()
        kernel = _FILETIME()
        user = _FILETIME()

        def _sample():
            ctypes.windll.kernel32.GetSystemTimes(
                ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)
            )
            i_v = _ft_to_int(idle)
            t_v = _ft_to_int(kernel) + _ft_to_int(user)
            return i_v, t_v

        with _cpu_lock:
            i_now, t_now = _sample()
            if _prev_idle is None or _prev_total is None or t_now <= _prev_total:
                _prev_idle, _prev_total = i_now, t_now
                time.sleep(0.06)
                i_now, t_now = _sample()
            d_idle = max(0, i_now - _prev_idle)
            d_total = max(1, t_now - _prev_total)
            _prev_idle, _prev_total = i_now, t_now
            busy = max(0.0, min(100.0, (1.0 - (d_idle / float(d_total))) * 100.0))
            return round(busy, 1)
    except Exception:
        return 0.0


def get_gpu_utilization() -> Dict[str, Any]:
    """Query active GPU utilization from NVIDIA SMI or Windows GPU Engine counters cleanly."""
    # Try NVIDIA SMI first (fast ~40ms)
    try:
        res = subprocess.run(
            ["nvidia-smi", "--query-gpu=utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=2,
        )
        if res.returncode == 0 and res.stdout.strip():
            parts = [p.strip() for p in res.stdout.strip().splitlines()[0].split(",")]
            if len(parts) >= 3:
                return {
                    "gpu_percent": float(parts[0]),
                    "gpu_mem_used_mb": float(parts[1]),
                    "gpu_mem_total_mb": float(parts[2]),
                }
    except Exception:
        pass

    # Fallback: Windows Performance Counter for GPU Engines (covers Intel HD/UHD QSV & AMD!)
    try:
        ps_cmd = (
            "(Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -ErrorAction SilentlyContinue"
            ".CounterSamples | Measure-Object -Property CookedValue -Sum).Sum"
        )
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_cmd],
            capture_output=True, text=True, timeout=3,
        )
        if res.returncode == 0 and res.stdout.strip():
            val = float(res.stdout.strip())
            return {
                "gpu_percent": round(max(0.0, min(100.0, val)), 1),
                "gpu_mem_used_mb": None,
                "gpu_mem_total_mb": None,
            }
    except Exception:
        pass

    return {"gpu_percent": 0.0, "gpu_mem_used_mb": None, "gpu_mem_total_mb": None}


def capture_resource_snapshot(include_gpu: bool = True) -> Dict[str, Any]:
    """Capture a lightweight system telemetry snapshot."""
    ram = get_ram_usage()
    cpu = get_cpu_percent()
    gpu = get_gpu_utilization() if include_gpu else {"gpu_percent": 0.0}
    return {
        "cpu_percent": cpu,
        "gpu_percent": float(gpu.get("gpu_percent") or 0.0),
        "ram_used_mb": ram["ram_used_mb"],
        "ram_total_mb": ram["ram_total_mb"],
        "ram_percent": ram["ram_percent"],
    }
