"""ClipForge AI - YouTube Video Downloader Service (yt-dlp)."""
import asyncio
import importlib.util
import json
import os
import re
import shutil
import sys
from pathlib import Path
from typing import Callable, Optional
from app.core.config import settings, ensure_system_tools_in_path


_PCT_RE = re.compile(r"\[download\]\s+(\d+(?:\.\d+)?)%")


def _yt_dlp_command() -> list[str]:
    if path := shutil.which("yt-dlp"):
        return [path]
    if importlib.util.find_spec("yt_dlp") is not None:
        return [sys.executable, "-m", "yt_dlp"]
    raise FileNotFoundError("yt-dlp is not installed")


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


def _find_best_subtitle(output_dir: Path, preferred_lang: str = "en") -> Optional[str]:
    """Pick the best downloaded subtitle file strictly matching requested subtitle language."""
    pref = (preferred_lang or "en").strip().lower().split("-")[0]
    if pref == "original":
        return None
    candidates = []
    for ext_priority, ext in enumerate((".json3", ".vtt", ".srt")):
        for f in output_dir.glob(f"source*{ext}"):
            name_lower = f.name.lower()
            parts = name_lower.split(".")
            track_tag = parts[-2] if len(parts) >= 3 else ""
            track_base = track_tag.split("-")[0]
            if pref == "en":
                if track_base != "en":
                    continue
                is_manual = track_tag == "en"
                candidates.append((0 if is_manual else 1, ext_priority, str(f)))
            else:
                if track_base == pref:
                    is_manual = track_tag == pref
                    candidates.append((0 if is_manual else 1, ext_priority, str(f)))
    if not candidates:
        return None
    candidates.sort()
    return candidates[0][2]


def _should_use_system_certs() -> bool:
    """Use OS / configured SSL_CERT_FILE trust store instead of static certifi on Windows or custom-CA envs."""
    return sys.platform == "win32" or bool(
        os.environ.get("SSL_CERT_FILE") or os.environ.get("REQUESTS_CA_BUNDLE")
    )


def _apply_ytdlp_runtime_flags(cmd: list[str], use_node: bool, use_system_certs: bool) -> list[str]:
    """Attach JS runtime and strict system-CA flags without disabling TLS verification."""
    if use_system_certs:
        cmd.extend(["--compat-options", "no-certifi"])
    if use_node:
        cmd.extend(["--js-runtimes", "node", "--remote-components", "ejs:github"])
    return cmd


async def _stop_download_process(process):
    if process is None or process.returncode is not None:
        return
    try:
        process.kill()
    except ProcessLookupError:
        pass
    # Drain the pipes. On Windows a killed yt-dlp subprocess can still have
    # queued output, and waiting alone can leave its pipe transports open.
    await process.communicate()


async def _try_fetch_subtitles(
    url: str,
    output_dir: Path,
    use_node: bool,
    use_system_certs: bool,
    subtitle_language: str = "en",
) -> Optional[str]:
    """Best-effort fast fetch of target-language captions (default English) without risking video download failure."""
    pref = (subtitle_language or "en").strip().lower().split("-")[0]
    if pref == "original":
        return None
    sub_langs = "en,en-US,en-GB" if pref == "en" else f"{pref}"
    output_template = str(output_dir / "source.%(ext)s")
    cmd = [
        *_yt_dlp_command(),
        "--no-playlist",
        "--skip-download",
        "--write-subs",
        "--sub-langs", sub_langs,
        "--sub-format", "json3/vtt/srt",
        "--no-warnings",
        "-o", output_template,
        url,
    ]
    _apply_ytdlp_runtime_flags(cmd, use_node=use_node, use_system_certs=use_system_certs)

    proc = None
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        await asyncio.wait_for(proc.communicate(), timeout=20)
        return _find_best_subtitle(output_dir, preferred_lang=pref)
    except Exception:
        return _find_best_subtitle(output_dir, preferred_lang=pref)
    finally:
        await _stop_download_process(proc)


async def download_youtube_video(
    url: str,
    project_id: str,
    max_duration_minutes: int = 300,
    progress_callback: Optional[Callable[[float, str], None]] = None,
    subtitle_language: str = "en",
    source_height: int = 720,
) -> dict:
    """
    Download a public YouTube video using yt-dlp (720p H.264 MP4 preferred)
    plus best-effort subtitle fetch for instant transcript extraction.
    """
    ensure_system_tools_in_path()
    output_dir = settings.upload_path / project_id
    output_dir.mkdir(parents=True, exist_ok=True)
    output_template = str(output_dir / "source.%(ext)s")

    # Prefer H.264 at the requested export tier to avoid downloading unused pixels.
    fmt = (
        f"bestvideo[height<={source_height}][vcodec^=avc1]+bestaudio[acodec^=mp4a]/"
        f"best[height<={source_height}][ext=mp4]/"
        f"bestvideo[height<={source_height}]+bestaudio/"
        f"best[height<={source_height}]/"
        "bestvideo[height<=1080][vcodec^=avc1]+bestaudio/"
        "bestvideo[height<=1080]+bestaudio/"
        "best[height<=1080]/best"
    )

    cmd = [
        *_yt_dlp_command(),
        "--no-playlist",
        "--concurrent-fragments", "4",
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
    use_system_certs = _should_use_system_certs()
    _apply_ytdlp_runtime_flags(cmd, use_node=use_node, use_system_certs=use_system_certs)

    if max_duration_minutes:
        url_index = cmd.index(url)
        cmd[url_index:url_index] = ["--match-filter", f"duration<={max_duration_minutes * 60}"]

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

    sub_task = None
    proc = None
    try:
        sub_task = asyncio.create_task(
            _try_fetch_subtitles(
                url,
                output_dir,
                use_node=use_node,
                use_system_certs=use_system_certs,
                subtitle_language=subtitle_language,
            )
        )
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
            timeout=settings.YOUTUBE_SOURCE_DOWNLOAD_TIMEOUT_SECONDS,
        )

        stdout_text = "\n".join(stdout_lines).strip()
        stderr_text = "\n".join(stderr_lines).strip()

        if proc.returncode != 0:
            sub_task.cancel()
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
            sub_task.cancel()
            raise ValueError(
                f"Video was skipped or exceeds the {max_duration_minutes}-minute limit."
            )

        info = _parse_last_json(stdout_text)

        thumbnail = None
        for f in output_dir.iterdir():
            if f.suffix.lower() in (".jpg", ".png", ".webp"):
                thumbnail = str(f)
                break

        subtitle_file = await sub_task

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
        raise RuntimeError("YouTube did not finish downloading within the configured source timeout.")
    except (ValueError, RuntimeError):
        raise
    except Exception as e:
        raise RuntimeError(f"YouTube download error: {str(e)}")

    finally:
        if sub_task is not None and not sub_task.done():
            sub_task.cancel()
            await asyncio.gather(sub_task, return_exceptions=True)
        await _stop_download_process(proc)


def check_ytdlp_installed() -> bool:
    """Check if yt-dlp is available."""
    ensure_system_tools_in_path()
    return shutil.which("yt-dlp") is not None or importlib.util.find_spec("yt_dlp") is not None
