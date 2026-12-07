"""Reuse complete transcripts for exact decoded audio within one account."""
from copy import deepcopy
from hashlib import sha256
from pathlib import Path


def audio_fingerprint(path: str) -> str | None:
    try:
        digest = sha256()
        with open(path, "rb") as audio:
            for block in iter(lambda: audio.read(1 << 20), b""):
                digest.update(block)
        return digest.hexdigest()
    except OSError:
        return None


def find_complete_transcript(project, projects, audio_path, fingerprint, language, uploads_root, is_valid):
    if not fingerprint or not project.get("user_id"):
        return None

    # Older projects lack a stored hash. For those, check only recordings with
    # the same YouTube identity or the same upload size and duration.
    try:
        size = Path(audio_path).stat().st_size
    except OSError:
        return None

    for other in reversed(list(projects)):
        if other.get("id") == project.get("id") or other.get("user_id") != project["user_id"]:
            continue

        alternatives = other.get("transcripts_by_lang") or {}
        previous = alternatives.get(language) or other.get("transcript")
        if not previous or not previous.get("complete_for_analysis") or not is_valid(previous, language):
            continue

        previous_hash = previous.get("audio_fingerprint")
        if not previous_hash:
            same_youtube = project.get("youtube_id") and project["youtube_id"] == other.get("youtube_id")
            same_upload = (
                project.get("source_type") == other.get("source_type") == "upload"
                and project.get("file_size")
                and project["file_size"] == other.get("file_size")
                and project.get("duration") == other.get("duration")
            )
            if not (same_youtube or same_upload) or not other.get("id"):
                continue
            prior_audio = uploads_root / other["id"] / "audio.wav"
            try:
                if prior_audio.stat().st_size != size:
                    continue
            except OSError:
                continue
            previous_hash = audio_fingerprint(str(prior_audio))

        if previous_hash == fingerprint:
            transcript = deepcopy({
                key: value for key, value in previous.items()
                if key not in ("candidate_moments", "clip_analysis_cache")
            })
            transcript["audio_fingerprint"] = fingerprint
            return transcript
    return None
