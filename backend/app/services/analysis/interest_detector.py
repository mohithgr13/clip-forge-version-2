"""ClipForge AI - AI Interest Detection Engine

Analyzes transcripts (and duration fallback) to find the most engaging,
interesting, and viral-worthy moments in a video.

Uses LLM (Gemini or OpenAI) when configured, and falls back to a calibrated
context-aware heuristic scoring engine locally.
"""
import json
import re
from typing import List, Dict, Any, Optional
from app.core.config import settings


HOOK_PATTERNS = [
    r"you won'?t believe", r"here'?s the thing", r"listen to this",
    r"what happened next", r"i never expected", r"the crazy part is",
    r"this changed everything", r"nobody talks about", r"the truth is",
    r"i'?m going to tell you", r"let me explain", r"this is insane",
    r"plot twist", r"breaking news", r"the secret", r"why does",
    r"most people don'?t", r"think about it", r"imagine if",
    r"stop doing", r"don'?t ever", r"biggest mistake",
]

EMOTIONAL_WORDS = {
    "love", "hate", "amazing", "incredible", "unbelievable", "shocking",
    "heartbreaking", "devastating", "inspiring", "terrifying", "hilarious",
    "furious", "ecstatic", "overwhelmed", "grateful", "disgusted",
    "passionate", "desperate", "brilliant", "catastrophic", "miraculous",
    "crazy", "insane", "scared", "afraid", "proud", "excited", "unreal",
    "obsessed", "powerful", "beautiful", "worst", "best", "struggled",
}

SURPRISE_WORDS = {
    "suddenly", "unexpectedly", "plot twist", "revealed", "discovered",
    "turns out", "actually", "secretly", "never knew", "surprised",
    "shocked", "jaw-dropping", "bombshell", "twist", "reveal", "weird",
    "strange", "wait", "actually", "truth", "hidden", "realized",
}

FUNNY_PATTERNS = [
    r"\b(lol|lmao|haha|rofl)\b",
    r"(funny|hilarious|joke|punchline|comedy|laugh|ridiculous|absurd)",
    r"(no way|are you kidding|you'?re joking|seriously\?|what the)",
]

INFORMATIVE_PATTERNS = [
    r"(research shows|studies show|according to|data suggests|percent|%)",
    r"(step \d|first|second|third|the key is|important|essential|reason why)",
    r"(how to|tutorial|guide|tips? for|hack|strategy|method|framework|rule)",
    r"\b(because|therefore|specifically|for example|the difference is)\b",
]

CONTRAST_WORDS = {
    "but", "however", "actually", "instead", "until", "yet", "although", "except",
}


def _score_segment_heuristic(text: str, duration: float = 30.0) -> Dict[str, Any]:
    """Score a text window on a calibrated 0-100 scale."""
    text_lower = text.lower()
    words = text_lower.split()
    word_count = len(words)

    hook_hits = sum(1 for p in HOOK_PATTERNS if re.search(p, text_lower, re.I))
    question_hits = text.count("?")
    exclamation_hits = text.count("!")
    hook = min(10.0, hook_hits * 2.5 + question_hits * 1.2 + exclamation_hits * 1.0 + 1.5)

    emotional_hits = sum(1 for w in EMOTIONAL_WORDS if w in text_lower)
    emotional = min(10.0, emotional_hits * 2.0 + exclamation_hits * 1.2 + 1.5)

    surprise_hits = sum(1 for w in SURPRISE_WORDS if w in text_lower)
    contrast_hits = sum(1 for w in words if w.strip(".,!?;:\"'") in CONTRAST_WORDS)
    surprise = min(10.0, surprise_hits * 2.2 + contrast_hits * 0.8 + 1.0)

    funny_hits = sum(1 for p in FUNNY_PATTERNS if re.search(p, text_lower, re.I))
    funny = min(10.0, funny_hits * 2.5 + 0.5)

    info_hits = sum(1 for p in INFORMATIVE_PATTERNS if re.search(p, text_lower, re.I))
    number_hits = len(re.findall(r"\b\d+(?:\.\d+)?%?\b", text))
    info = min(10.0, info_hits * 2.0 + number_hits * 0.8 + 2.0)

    # Pacing & completeness (ideal short speech pace: ~2.0-3.2 words/sec)
    wps = word_count / max(duration, 1.0)
    pacing_bonus = 10.0 if 1.6 <= wps <= 3.5 else (7.0 if wps >= 0.8 else 4.0)
    completeness = 10.0 if text.rstrip().endswith((".", "!", "?")) else 5.0

    # Calibrated weighted score on 0-100 scale
    raw_score = (
        hook * 2.2
        + emotional * 1.8
        + surprise * 1.8
        + funny * 1.2
        + info * 1.6
        + pacing_bonus * 0.8
        + completeness * 0.6
    )
    # Typical rich clip: ~50-92; baseline conversational clip: ~38-60
    engagement = max(25.0, min(98.0, raw_score + 20.0))

    category_scores = {
        "hook": hook_hits * 3.0 + question_hits * 1.5,
        "thrilling": hook_hits * 2.0 + surprise_hits * 2.0 + exclamation_hits,
        "funny": funny_hits * 3.5,
        "emotional": emotional_hits * 2.5 + exclamation_hits,
        "surprising": surprise_hits * 2.8 + contrast_hits * 0.8,
        "informative": info_hits * 2.2 + number_hits * 1.0 + 0.5,
        "powerful": hook_hits * 1.5 + emotional_hits * 1.8 + 0.3,
    }
    category = max(category_scores, key=category_scores.get)

    return {
        "engagement_score": round(engagement, 1),
        "hook_strength": round(hook, 1),
        "emotional_intensity": round(emotional, 1),
        "surprise_factor": round(surprise, 1),
        "information_value": round(info, 1),
        "category": category,
    }


def _build_clip_windows(
    segments: List[Dict],
    min_duration: int,
    max_duration: int,
) -> List[Dict]:
    """Build candidate clip windows from transcript segments respecting sentence boundaries."""
    if not segments:
        return []

    total_speech_span = segments[-1]["end"] - segments[0]["start"]
    effective_min = min(min_duration, max(3, int(total_speech_span * 0.8))) if total_speech_span < min_duration else min_duration

    candidates = []
    n = len(segments)

    for i in range(n):
        window_parts = []
        window_start = segments[i]["start"]

        for j in range(i, n):
            seg = segments[j]
            window_parts.append(seg["text"])
            window_end = seg["end"]
            dur = window_end - window_start

            if dur < effective_min and j < n - 1:
                continue
            if dur > max_duration and len(window_parts) > 1:
                # Step back to keep within max_duration
                window_parts.pop()
                window_end = segments[j - 1]["end"]
                dur = window_end - window_start
                break

            # Prefer natural sentence ending unless approaching max_duration
            ends_sentence = seg["text"].rstrip().endswith((".", "!", "?", "\""))
            if ends_sentence or dur >= max_duration * 0.75 or j == n - 1:
                text = " ".join(window_parts).strip()
                if text and dur >= 2.0:
                    scores = _score_segment_heuristic(text, dur)
                    candidates.append({
                        "start_time": round(window_start, 2),
                        "end_time": round(window_end, 2),
                        "duration": round(dur, 2),
                        "text": text,
                        **scores,
                    })
                break

    return candidates


def _build_duration_fallback_windows(
    duration: float,
    min_duration: int,
    max_duration: int,
    max_clips: int,
) -> List[Dict]:
    """Fallback visual/time-slice windows when audio has sparse or no speech."""
    if duration <= 0:
        return []

    clip_len = min(max_duration, max(min_duration, 30))
    if duration <= clip_len:
        return [{
            "start_time": 0.0,
            "end_time": round(duration, 2),
            "duration": round(duration, 2),
            "title": "Featured Highlight",
            "description": "Full highlight sequence extracted from video.",
            "category": "informative",
            "engagement_score": 68.0,
            "hook_strength": 6.5,
            "emotional_intensity": 6.0,
            "surprise_factor": 6.0,
            "information_value": 7.0,
            "transcript_excerpt": "",
            "reasoning": "Selected entire compact video highlight.",
        }]

    step = max(clip_len, duration / max(max_clips, 1))
    windows = []
    t = 0.0
    idx = 1
    while t + 5.0 < duration and len(windows) < max_clips:
        end_t = min(duration, t + clip_len)
        windows.append({
            "start_time": round(t, 2),
            "end_time": round(end_t, 2),
            "duration": round(end_t - t, 2),
            "title": f"Visual Highlight #{idx}",
            "description": "Automated highlight segment based on pacing and structure.",
            "category": "thrilling" if idx == 1 else "informative",
            "engagement_score": round(max(45.0, 75.0 - (idx - 1) * 4.0), 1),
            "hook_strength": 6.5,
            "emotional_intensity": 6.0,
            "surprise_factor": 5.5,
            "information_value": 6.5,
            "transcript_excerpt": "",
            "reasoning": "Automatically sampled highlight segment.",
        })
        t += step
        idx += 1
    return windows


async def analyze_with_llm(
    full_text: str,
    segments: List[Dict],
    max_clips: int,
    min_duration: int,
    max_duration: int,
) -> List[Dict]:
    """Use LLM (Gemini or OpenAI) to identify the most engaging moments."""
    if not (
        (settings.LLM_PROVIDER == "gemini" and settings.GOOGLE_API_KEY)
        or settings.OPENAI_API_KEY
    ):
        return []

    timestamped_lines = []
    for seg in segments:
        timestamped_lines.append(f"[{seg['start']:.1f}s - {seg['end']:.1f}s] {seg['text']}")
    timestamped = "\n".join(timestamped_lines)

    prompt = f"""You are a viral content expert. Analyze this video transcript and find the {max_clips} most engaging moments that would make great short-form clips (TikTok, Reels, Shorts).

TRANSCRIPT (timestamps in seconds):
{timestamped[:12000]}

RULES:
- Each clip must be {min_duration}-{max_duration} seconds long
- Use start_time and end_time in SECONDS (floating point numbers)
- Find moments with strong hooks, emotional peaks, surprising reveals, funny moments, or valuable information
- Ensure each clip has a complete thought - never cut mid-sentence
- Include context before key reveals
- Rank by viral potential and avoid overlapping clips

Respond with ONLY a valid JSON array of objects:
[
  {{
    "start_time": <seconds>,
    "end_time": <seconds>,
    "title": "<catchy title>",
    "description": "<why this moment is engaging>",
    "category": "<thrilling|funny|emotional|surprising|informative|powerful|hook>",
    "engagement_score": <0-100>,
    "hook_strength": <0-10>,
    "emotional_intensity": <0-10>,
    "surprise_factor": <0-10>,
    "information_value": <0-10>,
    "reasoning": "<why this would go viral>"
  }}
]"""

    try:
        if settings.LLM_PROVIDER == "gemini" and settings.GOOGLE_API_KEY:
            return await _call_gemini(prompt)
        elif settings.OPENAI_API_KEY:
            return await _call_openai(prompt)
    except Exception as e:
        print(f"LLM analysis failed, falling back to heuristic: {e}")

    return []


async def _call_gemini(prompt: str) -> List[Dict]:
    """Call Google Gemini API."""
    import httpx

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.LLM_MODEL}:generateContent"

    async with httpx.AsyncClient(timeout=120) as client:
        resp = await client.post(
            url,
            params={"key": settings.GOOGLE_API_KEY},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"temperature": 0.3, "maxOutputTokens": 4096},
            },
        )
        resp.raise_for_status()
        data = resp.json()
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        json_match = re.search(r"\[.*\]", text, re.DOTALL)
        if json_match:
            return json.loads(json_match.group())
    return []


async def _call_openai(prompt: str) -> List[Dict]:
    """Call OpenAI-compatible API."""
    import httpx

    async with httpx.AsyncClient(timeout=120) as client:
        resp = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
            json={
                "model": settings.LLM_MODEL if settings.LLM_PROVIDER == "openai" else "gpt-4o-mini",
                "messages": [{"role": "user", "content": prompt}],
                "temperature": 0.3,
                "max_tokens": 4096,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        text = data["choices"][0]["message"]["content"]
        json_match = re.search(r"\[.*\]", text, re.DOTALL)
        if json_match:
            return json.loads(json_match.group())
    return []


def _extract_excerpt(segments: List[Dict], start: float, end: float) -> str:
    parts = [
        s["text"] for s in segments
        if s["end"] > start and s["start"] < end
    ]
    return " ".join(parts).strip()


async def analyze_transcript(
    transcript: Dict[str, Any],
    duration: float,
    min_duration: int = 15,
    max_duration: int = 60,
    max_clips: int = 5,
    categories: Optional[List[str]] = None,
) -> List[Dict]:
    """
    Identify top clip candidates from transcript + video duration.
    1. Try LLM-based analysis if configured
    2. Use calibrated context-aware heuristics
    3. Fall back to duration highlights if audio lacks speech
    """
    segments = transcript.get("segments", [])
    full_text = transcript.get("full_text", "")
    effective_duration = float(duration or (segments[-1]["end"] if segments else 0))

    llm_candidates = []
    if segments:
        llm_candidates = await analyze_with_llm(
            full_text, segments, max_clips, min_duration, max_duration
        )

    all_candidates: List[Dict] = []

    if llm_candidates:
        for c in llm_candidates:
            start = max(0.0, float(c.get("start_time", 0)))
            end = float(c.get("end_time", start + min_duration))
            if effective_duration > 0:
                end = min(effective_duration, end)
            if end - start < 2.0:
                continue
            c["start_time"] = round(start, 2)
            c["end_time"] = round(end, 2)
            c["duration"] = round(end - start, 2)
            c.setdefault("transcript_excerpt", _extract_excerpt(segments, start, end))
            c.setdefault("description", c.get("reasoning", "High-engagement AI pick"))
            c.setdefault("reasoning", "Selected by LLM viral analysis")
            all_candidates.append(c)

    if not all_candidates and segments:
        heuristic_candidates = _build_clip_windows(segments, min_duration, max_duration)
        for c in heuristic_candidates:
            c["title"] = _generate_title(c.get("text", ""))
            c["description"] = (
                f"{c.get('category', 'highlight').capitalize()} moment • "
                f"{round(c['duration'])}s complete thought with score {c['engagement_score']}/100"
            )
            c["transcript_excerpt"] = c.get("text", "")
            c["reasoning"] = "Selected by context-aware narrative and hook scoring"
            all_candidates.append(c)

    if not all_candidates and effective_duration > 0:
        all_candidates = _build_duration_fallback_windows(
            effective_duration, min_duration, max_duration, max_clips
        )

    all_candidates = _remove_overlaps(all_candidates)

    if categories:
        cat_values = [getattr(c, "value", c) for c in categories]
        filtered = [c for c in all_candidates if c.get("category") in cat_values]
        if filtered:
            all_candidates = filtered

    all_candidates.sort(key=lambda x: x.get("engagement_score", 0), reverse=True)
    return all_candidates[:max_clips]


def _generate_title(text: str) -> str:
    """Generate a concise catchy title from transcript text."""
    cleaned = re.sub(r"\s+", " ", text).strip()
    words = cleaned.split()[:8]
    title = " ".join(words).rstrip(".,;:")
    if len(title) > 55:
        title = title[:52] + "..."
    return title or "Featured Moment"


def _remove_overlaps(candidates: List[Dict], min_gap: float = 2.0) -> List[Dict]:
    """Remove overlapping clip candidates, keeping higher-scored ones."""
    if not candidates:
        return []

    sorted_candidates = sorted(
        candidates, key=lambda x: x.get("engagement_score", 0), reverse=True
    )

    result = []
    for c in sorted_candidates:
        overlaps = any(
            c["start_time"] < existing["end_time"] + min_gap
            and c["end_time"] > existing["start_time"] - min_gap
            for existing in result
        )
        if not overlaps:
            result.append(c)

    return result
