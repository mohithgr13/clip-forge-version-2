"""ClipForge AI - YouTube Video Downloader Service (yt-dlp)."""
import asyncio
import json
import re
import shutil
from pathlib import Path
from typing import Callable, Optional
from app.core.config import settings, ensure_system_tools_in_path


_PCT_RE = re.compile(r"\[download\]\s+(\d+(?:\.\d+)?)%")


def _parse_last_json(stdout_text: str) -> dict:
    """Parse yt-dlp --print-json output, handling multiple lines cleanly."""
    for line in reversed(stdout_text.splitlines()):
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            try:
                return json.loads(line)
            except json.JSONDecodeError:
                continue
    return {}


def _find_best_subtitle(output_dir: Path) -> Optional[str]:
    """Pick the best downloaded subtitle file (preferring English json3/vtt/srt)."""
    candidates = []
    for ext_priority, ext in enumerate((".json3", ".vtt", ".srt")):
        for f in output_dir.glob(f"source*{ext}"):
            name_lower = f.name.lower()
            is_en = ".en" in name_lower
            candidates.append((0 if is_en else 1, ext_priority, str(f)))
    if not candidates:
        return None
    candidates.sort()
    return candidates[0][2]


async def _try_fetch_subtitles(
    url: str,
    output_dir: Path,
    use_node: bool,
) -> Optional[str]:
    """Best-effort fast fetch of English captions without risking video download failure."""
    output_template = str(output_dir / "source.%(ext)s")
    cmd = [
        "yt-dlp",
        "--no-playlist",
        "--skip-download",
        "--write-auto-subs",
        "--write-subs",
        "--sub-langs", "en-orig,en,en-US",
        "--sub-format", "vtt/srt/json3",
        "--no-warnings",
        "-o", output_template,
        url,
    ]
    if use_node:
        cmd.extend(["--js-runtimes", "node", "--remote-components", "ejs:github"])

    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        await asyncio.wait_for(proc.communicate(), timeout=20)
        return _find_best_subtitle(output_dir)
    except Exception:
        return _find_best_subtitle(output_dir)


async def download_youtube_video(
    url: str,
    project_id: str,
    max_duration_minutes: int = 60,
    progress_callback: Optional[Callable[[float, str], None]] = None,
) -> dict:
    """
    Download a public YouTube video using yt-dlp (720p H.264 MP4 preferred)
    plus best-effort subtitle fetch for instant transcript extraction.
    """
    ensure_system_tools_in_path()
    output_dir = settings.upload_path / project_id
    output_dir.mkdir(parents=True, exist_ok=True)
    output_template = str(output_dir / "source.%(ext)s")

    # Prefer fast H.264 720p MP4 (hardware-friendly & small), fallback up to 1080p
    fmt = (
        "bestvideo[height<=720][vcodec^=avc1]+bestaudio[acodec^=mp4a]/"
        "best[height<=720][ext=mp4]/"
        "bestvideo[height<=720]+bestaudio/"
        "best[height<=720]/"
        "bestvideo[height<=1080][vcodec^=avc1]+bestaudio/"
        "bestvideo[height<=1080]+bestaudio/"
        "best[height<=1080]/best"
    )

    cmd = [
        "yt-dlp",
        "--no-playlist",
        "--merge-output-format", "mp4",
        "-f", fmt,
        "--write-thumbnail",
        "--convert-thumbnails", "jpg",
        "--newline",
        "--print-json",
        "--no-warnings",
        "-o", output_template,
        url,
    ]

    use_node = shutil.which("node") is not None
    if use_node:
        cmd.extend(["--js-runtimes", "node", "--remote-components", "ejs:github"])

    if max_duration_minutes:
        cmd.insert(1, "--match-filter")
        cmd.insert(2, f"duration<={max_duration_minutes * 60}")

    stdout_lines: list[str] = []
    stderr_lines: list[str] = []

    async def _read_stream(stream, buf, track_progress: bool):
        while True:
            line_bytes = await stream.readline()
            if not line_bytes:
                break
            line = line_bytes.decode("utf-8", errors="replace").rstrip("\r\n")
            buf.append(line)
            if track_progress and progress_callback:
                m = _PCT_RE.search(line)
                if m:
                    pct = float(m.group(1))
                    progress_callback(round(2.0 + (pct * 0.07), 1), f"Downloading YouTube video ({pct:.0f}%)...")

    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            limit=10 * 1024 * 1024,
        )

        await asyncio.wait_for(
            asyncio.gather(
                _read_stream(proc.stdout, stdout_lines, True),
                _read_stream(proc.stderr, stderr_lines, True),
                proc.wait(),
            ),
            timeout=600,
        )

        stdout_text = "\n".join(stdout_lines).strip()
        stderr_text = "\n".join(stderr_lines).strip()

        if proc.returncode != 0:
            if "is not a valid URL" in stderr_text or "Unsupported URL" in stderr_text:
                raise ValueError(f"Invalid YouTube URL: {url}")
            if "Video unavailable" in stderr_text:
                raise ValueError("This video is unavailable or private.")
            if "Sign in" in stderr_text:
                raise ValueError("This video requires sign-in and cannot be downloaded.")
            if "confirm your age" in stderr_text:
                raise ValueError("This video is age-restricted and cannot be processed.")
            raise RuntimeError(f"yt-dlp failed: {stderr_text[:500]}")

        downloaded_file = None
        for f in output_dir.iterdir():
            if f.suffix.lower() == ".mp4" and f.stem.startswith("source"):
                downloaded_file = f
                break
        if not downloaded_file:
            for f in output_dir.iterdir():
                if f.suffix.lower() in (".mp4", ".mkv", ".webm", ".mov"):
                    downloaded_file = f
                    break

        if not downloaded_file:
            raise ValueError(
                f"Video was skipped or exceeds the {max_duration_minutes}-minute limit."
            )

        info = _parse_last_json(stdout_text)

        thumbnail = None
        for f in output_dir.iterdir():
            if f.suffix.lower() in (".jpg", ".png", ".webp"):
                thumbnail = str(f)
                break

        subtitle_file = await _try_fetch_subtitles(url, output_dir, use_node)

        return {
            "filepath": str(downloaded_file),
            "title": info.get("title", "YouTube Video"),
            "duration": float(info.get("duration") or 0),
            "resolution": f"{info.get('width', 0)}x{info.get('height', 0)}",
            "thumbnail": thumbnail,
            "subtitle_file": subtitle_file,
            "description": (info.get("description") or "")[:500],
            "uploader": info.get("uploader", ""),
            "view_count": info.get("view_count", 0),
        }

    except asyncio.TimeoutError:
        raise RuntimeError("YouTube download timed out (10 min limit).")
    except (ValueError, RuntimeError):
        raise
    except Exception as e:
        raise RuntimeError(f"YouTube download error: {str(e)}")


def check_ytdlp_installed() -> bool:
    """Check if yt-dlp is available."""
    ensure_system_tools_in_path()
    return shutil.which("yt-dlp") is not None
