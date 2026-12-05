"""ClipForge AI - YouTube / VTT / SRT / JSON3 Subtitle Parser."""
import html
import json
import re
import unicodedata
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


_TIMESTAMP_RE = re.compile(
    r"(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})"
)
_INLINE_TS_RE = re.compile(r"<(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})>")
_TAG_RE = re.compile(r"<[^>]+>")
_NOISE_TAG_RE = re.compile(r"\[[^\]]{1,40}\]")
_ZERO_WIDTH_RE = re.compile(r"[\u200b\u200c\u200d\ufeff]")
_SPEAKER_PREFIX_RE = re.compile(r"^(?:>>\s*)+")


def _to_seconds(h: Optional[str], m: str, s: str, ms: str) -> float:
    return (int(h or 0) * 3600) + (int(m) * 60) + int(s) + (int(ms) / 1000.0)


def _clean_text(text: str) -> str:
    text = _TAG_RE.sub("", text)
    text = html.unescape(text)
    text = _ZERO_WIDTH_RE.sub("", text).replace("\ufffd", "")
    text = _NOISE_TAG_RE.sub("", text)
    text = re.sub(r"\s+([.,!?;:])", r"\1", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _extract_speaker_and_clean(text: str, current_speaker: int) -> Tuple[str, int, bool]:
    """Strip YouTube '>>' turn markers and advance speaker ID cleanly."""
    has_marker = bool(_SPEAKER_PREFIX_RE.search(text))
    cleaned = _SPEAKER_PREFIX_RE.sub("", text)
    cleaned = cleaned.replace(">>", "").strip()
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if has_marker:
        next_speaker = 2 if current_speaker == 1 else 1
        return cleaned, next_speaker, True
    return cleaned, current_speaker, False


def _detect_lang_from_filename(path: Path) -> str:
    parts = path.name.split(".")
    if len(parts) >= 3:
        code = parts[-2].split("-")[0].lower()
        if code in ("en", "eng") or parts[-2].lower().startswith("en-"):
            return "en"
        if 2 <= len(code) <= 3:
            return code
    return "en"


def is_english_transcript(parsed: Optional[Dict[str, Any]]) -> bool:
    """Verify parsed transcript/subtitles actually contain clean English (Latin-script) speech."""
    if not parsed:
        return False
    lang = str(parsed.get("language") or "").strip().lower().split("-")[0]
    if lang and lang not in ("en", "eng"):
        return False
    full_text = str(parsed.get("full_text") or "").strip()
    if not full_text or "\ufffd" in full_text:
        return False
    total_letters = 0
    latin_letters = 0
    for ch in full_text[:2500]:
        cat = unicodedata.category(ch)
        if cat and cat[0] == "L":
            total_letters += 1
            if ("A" <= ch <= "Z") or ("a" <= ch <= "z") or ("\u00c0" <= ch <= "\u024f"):
                latin_letters += 1
    if total_letters < 10:
        return False
    return (latin_letters / total_letters) >= 0.85


def _parse_vtt_line_words(raw_lines: List[str], cue_start: float, cue_end: float) -> List[Dict[str, Any]]:
    """
    Parse inline YouTube VTT word timestamps such as:
      'I <00:00:00.090><c>just </c><00:00:00.350><c>bought </c>'
    Returns word tokens with monotonic timestamps or empty list if none found.
    """
    joined = " ".join(raw_lines)
    if not _INLINE_TS_RE.search(joined):
        return []

    parts = _INLINE_TS_RE.split(joined)
    # re.split with 4 capture groups produces: [text0, h, m, s, ms, text1, ...]
    raw_tokens: List[Tuple[float, str]] = []
    idx = 0
    cur_t = cue_start
    while idx < len(parts):
        chunk = parts[idx]
        cleaned_chunk = _clean_text(chunk)
        if cleaned_chunk:
            for tok in cleaned_chunk.split():
                raw_tokens.append((cur_t, tok))
        if idx + 4 < len(parts):
            cur_t = max(cur_t, _to_seconds(parts[idx + 1], parts[idx + 2], parts[idx + 3], parts[idx + 4]))
        idx += 5

    # Remove standalone '>>' markers from word list while marking speaker_turn
    word_items: List[Dict[str, Any]] = []
    speaker_next = False
    for ts, tok in raw_tokens:
        if tok == ">>" or tok.startswith(">>"):
            tok = _SPEAKER_PREFIX_RE.sub("", tok).strip()
            speaker_next = True
            if not tok:
                continue
        word_items.append({
            "word": tok,
            "start": ts,
            "end": ts,
            "probability": 1.0,
            "speaker_turn": speaker_next,
        })
        speaker_next = False

    if not word_items:
        return []

    # Assign exact end timestamps from next word start (or cue_end)
    n = len(word_items)
    for k in range(n):
        ws = max(cue_start, word_items[k]["start"])
        if k > 0:
            ws = max(ws, word_items[k - 1]["end"])
        we_target = word_items[k + 1]["start"] if k + 1 < n else cue_end
        we = max(ws + 0.05, min(cue_end + 0.2, we_target))
        word_items[k]["start"] = round(ws, 3)
        word_items[k]["end"] = round(we, 3)

    return word_items


def _parse_json3(path: Path) -> Optional[Dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8", errors="replace"))
    events = data.get("events", [])
    segments: List[Dict[str, Any]] = []
    full_parts: List[str] = []
    speaker_id = 1

    for ev in events:
        segs = ev.get("segs")
        if not segs or "tStartMs" not in ev:
            continue
        ev_start = ev["tStartMs"] / 1000.0
        ev_dur = ev.get("dDurationMs", 2000) / 1000.0
        ev_end = ev_start + max(0.25, ev_dur)

        words: List[Dict[str, Any]] = []
        raw_parts: List[str] = []
        for idx, w in enumerate(segs):
            txt = html.unescape(_ZERO_WIDTH_RE.sub("", w.get("utf8", "")))
            raw_parts.append(txt)
            word_clean = _NOISE_TAG_RE.sub("", txt).strip()
            if not word_clean or word_clean == "\n":
                continue
            speaker_turn = False
            if word_clean.startswith(">>"):
                word_clean = _SPEAKER_PREFIX_RE.sub("", word_clean).strip()
                speaker_id = 2 if speaker_id == 1 else 1
                speaker_turn = True
                if not word_clean:
                    continue
            w_start = ev_start + (w.get("tOffsetMs", 0) / 1000.0)
            if idx + 1 < len(segs) and "tOffsetMs" in segs[idx + 1]:
                w_end = ev_start + (segs[idx + 1]["tOffsetMs"] / 1000.0)
            else:
                w_end = min(ev_end, w_start + 0.35)
            words.append({
                "word": word_clean,
                "start": round(w_start, 3),
                "end": round(max(w_start + 0.05, w_end), 3),
                "probability": 1.0,
                "speaker": f"Speaker {speaker_id}",
                **({"speaker_turn": True} if speaker_turn else {}),
            })

        text_raw = _NOISE_TAG_RE.sub("", "".join(raw_parts))
        text_clean = re.sub(r"\s+", " ", text_raw).replace(">>", "").strip()
        if not text_clean:
            continue

        if segments and text_clean == segments[-1]["text"]:
            continue

        start_t = round(ev_start, 3)
        end_t = round(max(start_t + 0.2, ev_end), 3)
        if segments and start_t < segments[-1]["end"]:
            if segments[-1]["end"] - segments[-1]["start"] > 0.25 and start_t > segments[-1]["start"] + 0.15:
                segments[-1]["end"] = start_t
            else:
                start_t = segments[-1]["end"]
                end_t = round(max(start_t + 0.2, end_t), 3)

        # Clamp word timings strictly inside [start_t, end_t]
        prev_we = start_t
        for wd in words:
            wd["start"] = round(max(prev_we, wd["start"]), 3)
            wd["end"] = round(max(wd["start"] + 0.04, wd["end"]), 3)
            prev_we = wd["end"]

        segments.append({
            "start": start_t,
            "end": end_t,
            "text": text_clean,
            "speaker": f"Speaker {speaker_id}",
            "confidence": 0.95,
            "words": words,
        })
        full_parts.append(text_clean)

    if len(segments) < 2:
        return None

    return {
        "language": _detect_lang_from_filename(path),
        "segments": segments,
        "full_text": " ".join(full_parts),
    }


def _parse_vtt_or_srt(path: Path) -> Optional[Dict[str, Any]]:
    content = path.read_text(encoding="utf-8", errors="replace")
    lines = content.splitlines()
    raw_cues: List[Dict[str, Any]] = []

    i = 0
    n = len(lines)
    while i < n:
        match = _TIMESTAMP_RE.search(lines[i])
        if not match:
            i += 1
            continue

        start = _to_seconds(match.group(1), match.group(2), match.group(3), match.group(4))
        end = _to_seconds(match.group(5), match.group(6), match.group(7), match.group(8))
        i += 1

        raw_lines: List[str] = []
        clean_lines: List[str] = []
        while i < n and lines[i].strip() != "":
            raw_ln = lines[i]
            cleaned = _clean_text(raw_ln)
            if cleaned:
                raw_lines.append(raw_ln)
                clean_lines.append(cleaned)
            i += 1

        if clean_lines:
            raw_cues.append({
                "start": start,
                "end": end,
                "lines": clean_lines,
                "raw_lines": raw_lines,
            })

    segments: List[Dict[str, Any]] = []
    seen_recent: List[str] = []
    speaker_id = 1

    for cue in raw_cues:
        # Ignore ultra-short 10-70ms transition flicker frames in rolling YouTube VTT
        if cue["end"] - cue["start"] < 0.08 and segments:
            seen_recent = cue["lines"][-2:]
            continue

        # Skip exact duplicate cues often present in styled YouTube VTTs
        joined_full = " ".join(cue["lines"]).strip()
        if (
            segments
            and joined_full == segments[-1].get("_raw_joined")
            and abs(cue["start"] - segments[-1]["start"]) < 0.08
        ):
            continue

        new_pairs = [
            (ln, rln)
            for ln, rln in zip(cue["lines"], cue["raw_lines"])
            if ln not in seen_recent
        ]
        chosen_lines = [p[0] for p in new_pairs] if new_pairs else cue["lines"]
        chosen_raw = [p[1] for p in new_pairs] if new_pairs else cue["raw_lines"]

        raw_text = " ".join(chosen_lines).strip()
        text, speaker_id, turned = _extract_speaker_and_clean(raw_text, speaker_id)
        seen_recent = cue["lines"][-2:]
        if not text:
            continue
        if segments and text == segments[-1]["text"] and abs(cue["start"] - segments[-1]["end"]) < 0.2:
            continue

        start_t = round(cue["start"], 3)
        end_t = round(max(start_t + 0.25, cue["end"]), 3)

        # Strictly prevent backwards overlap with previous segment
        if segments and start_t < segments[-1]["end"]:
            if start_t > segments[-1]["start"] + 0.15:
                segments[-1]["end"] = start_t
            else:
                start_t = segments[-1]["end"]
                end_t = round(max(start_t + 0.25, end_t), 3)

        words = _parse_vtt_line_words(chosen_raw, start_t, end_t)
        if words:
            cur_spk = speaker_id
            for wd in words:
                if wd.pop("speaker_turn", False):
                    cur_spk = 2 if cur_spk == 1 else 1
                wd["speaker"] = f"Speaker {cur_spk}"

        segments.append({
            "start": start_t,
            "end": end_t,
            "text": text,
            "speaker": f"Speaker {speaker_id}",
            "confidence": 0.9,
            "words": words,
            "_raw_joined": joined_full,
        })

    for seg in segments:
        seg.pop("_raw_joined", None)

    if len(segments) < 2:
        return None

    return {
        "language": _detect_lang_from_filename(path),
        "segments": segments,
        "full_text": " ".join(s["text"] for s in segments),
    }


def parse_subtitle_file(subtitle_path: Optional[str]) -> Optional[Dict[str, Any]]:
    """Parse a subtitle file (.json3, .vtt, .srt) into ClipForge transcript format."""
    if not subtitle_path:
        return None
    path = Path(subtitle_path)
    if not path.exists():
        return None

    try:
        suffix = path.suffix.lower()
        if suffix == ".json3":
            parsed = _parse_json3(path)
        elif suffix in (".vtt", ".srt"):
            parsed = _parse_vtt_or_srt(path)
        else:
            return None

        if parsed and len(parsed.get("full_text", "")) >= 20:
            return parsed
    except Exception:
        return None
    return None
