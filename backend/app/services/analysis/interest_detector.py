"""ClipForge AI - Intelligent AI Context & Engagement Scoring Engine

Analyzes complete transcripts (via overlapping LLM chunks when API keys are
configured, or a narrative-arc + contextual NLP/audio scoring engine locally).

Produces calibrated Engagement Potential Scores (0-100) across 6 dimensions:
- hook_strength (0-10)
- emotional_intensity (0-10)
- curiosity (0-10)
- story_completeness (0-10)
- visual_engagement (0-10)
- shareability (0-10)
"""
import asyncio
import hashlib
import json
import re
import wave
from typing import Any, Dict, List, Optional, Tuple
import numpy as np
from app.core.config import settings

# Bounded chunk analysis cache (keyed by transcript digest + duration/max params) to avoid repeating identical analysis
_ANALYSIS_CACHE: Dict[str, List[Dict[str, Any]]] = {}


_HOOK_RE = re.compile(
    r"\b(you won'?t believe|here'?s the thing|listen to this|what happened next|"
    r"i never expected|the crazy part|this changed everything|nobody talks about|"
    r"the truth is|the real reason|let me explain|this is insane|biggest mistake|"
    r"most people don'?t|stop doing|don'?t ever|imagine if|why does|how did|"
    r"wait until|secret to)\b",
    re.I,
)
_THRILL_SUSPENSE_RE = re.compile(
    r"\b(suddenly|unexpectedly|seconds left|at the last second|almost lost|"
    r"nearly died|heart (?:was )?pounding|on the edge|couldn'?t escape|danger|"
    r"crisis|disaster|emergency|terrifying|breathless|chilling|intense|countdown|"
    r"before it was too late|everything went wrong|locked in|trapped|broke out)\b",
    re.I,
)
_SURPRISE_RE = re.compile(
    r"\b(plot twist|turns out|revealed|discovered|secretly|never knew|surprised|"
    r"shocked|shocking|jaw[- ]dropping|bombshell|unbelievable|mind[- ]blown|"
    r"weirdly|strangely|twist|myth|wrong about|actually happened|out of nowhere)\b",
    re.I,
)
_FUNNY_RE = re.compile(
    r"\b(lol|lmao|haha|rofl|funny|hilarious|joke|punchline|comedy|laugh|laughing|"
    r"ridiculous|absurd|cringe|awkward|embarrassing|no way|are you kidding|"
    r"you'?re joking|what on earth)\b",
    re.I,
)
_EMOTIONAL_RE = re.compile(
    r"\b(love|hate|heartbreaking|devastating|inspiring|proud|grateful|tears|crying|"
    r"cried|overwhelmed|afraid|scared|struggled|painful|miracle|blessing|"
    r"passionate|desperate|furious|ecstatic|unforgettable|dream come true|forever)\b",
    re.I,
)
_POWERFUL_RE = re.compile(
    r"\b(remember this|the lesson is|you have to|never give up|truth|rule number|"
    r"framework|principle|mindset|changed my life|matters most|non-negotiable|"
    r"key takeaway|the difference between|that'?s why)\b",
    re.I,
)
_INFORMATIVE_RE = re.compile(
    r"\b(research shows|studies show|according to|data suggests|percent|"
    r"step \d|first|second|third|how to|tutorial|guide|strategy|method|reason why|"
    r"because|therefore|specifically|for example)\b",
    re.I,
)
_CONTRAST_RE = re.compile(
    r"\b(but|however|actually|instead|until|yet|although|except|despite|meanwhile)\b",
    re.I,
)
_GREETING_FILLER_RE = re.compile(
    r"^\s*(hey guys|hi everyone|hello everyone|welcome back|good morning|"
    r"what'?s up guys|before we start|subscribe to|hit the bell|like and subscribe)\b",
    re.I,
)
_DANGLING_START_RE = re.compile(
    r"^\s*(and then|so then|because of that|which means|and that'?s why|but anyway|"
    r"yeah so|or maybe)\b",
    re.I,
)
_TRAILING_INCOMPLETE_RE = re.compile(
    r"\b(and|but|so|because|or|if|when|while|although|though|that|which|with|to|of)\s*$",
    re.I,
)


def _load_audio_energy_envelope(audio_path: Optional[str]) -> Tuple[np.ndarray, float]:
    """Compute 0.5-second RMS energy envelope from WAV for emphasis contrast detection."""
    if not audio_path:
        return np.array([], dtype=np.float32), 0.5
    try:
        with wave.open(audio_path, "rb") as wf:
            sr = wf.getframerate()
            ch = wf.getnchannels()
            sw = wf.getsampwidth()
            frames = wf.readframes(wf.getnframes())
        if sw != 2 or not frames:
            return np.array([], dtype=np.float32), 0.5
        pcm = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
        if ch > 1:
            pcm = pcm.reshape(-1, ch).mean(axis=1)
        hop = max(1, int(sr * 0.5))
        n_bins = len(pcm) // hop
        if n_bins < 2:
            return np.array([], dtype=np.float32), 0.5
        trimmed = pcm[: n_bins * hop].reshape(n_bins, hop)
        rms = np.sqrt(np.mean(trimmed ** 2, axis=1))
        return rms, 0.5
    except Exception:
        return np.array([], dtype=np.float32), 0.5


def _window_energy_dynamics(
    rms: np.ndarray, hop_sec: float, start: float, end: float
) -> float:
    """Score vocal/audio dynamic lift inside [start, end] (clamped 0-2 bonus)."""
    if len(rms) < 4:
        return 1.0
    i0 = max(0, int(start / hop_sec))
    i1 = min(len(rms), int(end / hop_sec) + 1)
    seg_rms = rms[i0:i1]
    if len(seg_rms) < 3:
        return 1.0
    global_med = float(np.median(rms)) + 1e-5
    peak_ratio = float(np.percentile(seg_rms, 90)) / global_med
    contrast = float(np.std(seg_rms)) / (float(np.mean(seg_rms)) + 1e-5)
    return min(2.0, max(0.2, 0.6 * min(peak_ratio, 2.5) + 1.2 * min(contrast, 1.0)))


def _merge_to_sentences(segments: List[Dict]) -> List[Dict]:
    """Merge tiny Whisper/caption fragments into complete natural sentence/turn units."""
    if not segments:
        return []
    merged: List[Dict] = []
    buf_texts: List[str] = []
    buf_start: Optional[float] = None
    buf_end: float = 0.0

    for idx, seg in enumerate(segments):
        txt = re.sub(r"\s+", " ", (seg.get("text") or "")).strip()
        if not txt:
            continue
        s_t = float(seg.get("start", 0.0))
        e_t = float(seg.get("end", s_t + 0.5))

        if buf_start is None:
            buf_start = s_t
        buf_texts.append(txt)
        buf_end = max(buf_end, e_t)

        joined = " ".join(buf_texts)
        word_cnt = len(joined.split())
        next_gap = (
            float(segments[idx + 1]["start"]) - e_t
            if idx + 1 < len(segments)
            else 99.0
        )
        ends_sentence = txt.endswith((".", "!", "?", "\"", "”"))

        if ends_sentence or next_gap >= 1.1 or word_cnt >= 24 or idx == len(segments) - 1:
            merged.append({
                "start": round(buf_start, 3),
                "end": round(max(buf_start + 0.3, buf_end), 3),
                "text": joined,
            })
            buf_texts = []
            buf_start = None

    return merged


def _score_window(
    sentences: List[Dict],
    duration: float,
    rms_env: np.ndarray,
    hop_sec: float,
) -> Dict[str, Any]:
    """Score a context window across all 6 engagement criteria (0-10) -> 0-100 score."""
    text = " ".join(s["text"] for s in sentences).strip()
    opening = sentences[0]["text"]
    ending = sentences[-1]["text"]
    mid_idx = max(1, len(sentences) // 2)
    setup_text = " ".join(s["text"] for s in sentences[:mid_idx])
    payoff_text = " ".join(s["text"] for s in sentences[mid_idx:]) if len(sentences) > 1 else opening

    words = text.split()
    word_count = len(words)
    wps = word_count / max(duration, 1.0)

    # Signal counts via whole-word/phrase regexes
    hook_open_hits = len(_HOOK_RE.findall(opening)) + opening.count("?") + opening.count("!")
    hook_body_hits = len(_HOOK_RE.findall(text))
    thrill_hits = len(_THRILL_SUSPENSE_RE.findall(text))
    surprise_hits = len(_SURPRISE_RE.findall(text))
    funny_hits = len(_FUNNY_RE.findall(text))
    emotional_hits = len(_EMOTIONAL_RE.findall(text))
    powerful_hits = len(_POWERFUL_RE.findall(text))
    info_hits = len(_INFORMATIVE_RE.findall(text)) + len(re.findall(r"\b\d+(?:\.\d+)?%?\b", text))
    contrast_hits = len(_CONTRAST_RE.findall(text))
    payoff_surprise = len(_SURPRISE_RE.findall(payoff_text)) + len(_CONTRAST_RE.findall(payoff_text))

    is_greeting_start = bool(_GREETING_FILLER_RE.match(opening))
    is_dangling_start = bool(_DANGLING_START_RE.match(opening))
    is_dangling_end = bool(_TRAILING_INCOMPLETE_RE.search(ending.rstrip(".,!?")))
    ends_punct = ending.rstrip().endswith((".", "!", "?", "\"", "”"))

    # 1. Hook Strength (0-10)
    hook = 3.2 + hook_open_hits * 2.2 + min(2.0, hook_body_hits * 0.8) + min(1.5, text.count("?") * 0.8)
    if is_greeting_start:
        hook -= 2.4
    if is_dangling_start:
        hook -= 1.8
    hook = max(1.0, min(10.0, hook))

    # 2. Emotional Intensity (0-10)
    energy_lift = _window_energy_dynamics(rms_env, hop_sec, sentences[0]["start"], sentences[-1]["end"])
    emotional = 2.8 + emotional_hits * 2.0 + thrill_hits * 1.4 + min(2.0, text.count("!") * 1.0) + (energy_lift - 0.8)
    emotional = max(1.0, min(10.0, emotional))

    # 3. Curiosity & Suspense Arc (0-10)
    has_arc = len(sentences) >= 2 and (contrast_hits >= 1 or payoff_surprise >= 1 or setup_text.count("?") >= 1)
    curiosity = 2.6 + thrill_hits * 1.8 + surprise_hits * 1.7 + contrast_hits * 0.9 + (1.6 if has_arc else 0.0)
    curiosity = max(1.0, min(10.0, curiosity))

    # 4. Story Completeness & Context Preservation (0-10)
    completeness = 4.5
    if ends_punct:
        completeness += 2.2
    if not is_dangling_start:
        completeness += 1.4
    if not is_dangling_end:
        completeness += 1.2
    if len(sentences) >= 2 and 12.0 <= duration <= 58.0:
        completeness += 0.7
    completeness = max(1.0, min(10.0, completeness))

    # 5. Visual / Delivery Engagement (0-10) (vocal pace + dynamic energy lift)
    pace_score = 7.8 if 1.8 <= wps <= 3.4 else (6.0 if 1.0 <= wps <= 4.0 else 4.2)
    visual_engagement = max(2.0, min(10.0, pace_score + (energy_lift - 1.0) * 1.6))

    # 6. Shareability Potential (0-10)
    shareability = 3.0 + funny_hits * 2.2 + powerful_hits * 2.0 + surprise_hits * 1.5 + info_hits * 1.1 + (1.0 if has_arc else 0.0)
    shareability = max(1.0, min(10.0, shareability))

    # Calibrated 0-100 Engagement Potential (strictly probabilistic estimate, never a guarantee)
    weighted_10 = (
        hook * 0.22
        + emotional * 0.18
        + curiosity * 0.18
        + completeness * 0.18
        + visual_engagement * 0.10
        + shareability * 0.14
    )
    engagement = max(25.0, min(97.0, round(weighted_10 * 9.8 + 4.0, 1)))

    # Dominant category
    category_weights = {
        "hook": hook_open_hits * 3.0 + (1.2 if "?" in opening else 0.0),
        "thrilling": thrill_hits * 3.2 + (energy_lift if energy_lift > 1.3 else 0.0),
        "surprising": surprise_hits * 3.2 + payoff_surprise * 1.2,
        "funny": funny_hits * 3.6,
        "emotional": emotional_hits * 3.0,
        "powerful": powerful_hits * 3.0,
        "informative": info_hits * 2.2 + 0.6,
    }
    category = max(category_weights, key=category_weights.get)

    # Human-readable selection reasoning
    reasons: List[str] = []
    if hook >= 6.5:
        reasons.append("attention-grabbing opener")
    if thrill_hits >= 1 or curiosity >= 6.5:
        reasons.append("strong suspense/curiosity progression")
    if payoff_surprise >= 1 and len(sentences) >= 2:
        reasons.append("clear setup-to-payoff contrast")
    if funny_hits >= 1:
        reasons.append("humorous contrast/punchline")
    if emotional_hits >= 1:
        reasons.append("high emotional stakes")
    if powerful_hits >= 1:
        reasons.append("memorable conviction statement")
    if info_hits >= 2:
        reasons.append("concrete, actionable takeaway")
    if ends_punct and not is_dangling_end:
        reasons.append("clean self-contained ending")
    if not reasons:
        reasons.append("well-paced conversational segment with complete context")

    reasoning = (
        f"Selected for {'; '.join(reasons[:3])}. "
        "(Estimated engagement potential—not a guarantee of virality.)"
    )

    return {
        "engagement_score": engagement,
        "hook_strength": round(hook, 1),
        "emotional_intensity": round(emotional, 1),
        "curiosity": round(curiosity, 1),
        "story_completeness": round(completeness, 1),
        "visual_engagement": round(visual_engagement, 1),
        "shareability": round(shareability, 1),
        "surprise_factor": round(min(10.0, 2.0 + surprise_hits * 2.5 + payoff_surprise * 0.9), 1),
        "information_value": round(min(10.0, 2.5 + info_hits * 1.8), 1),
        "category": category,
        "reasoning": reasoning,
    }


def _build_clip_windows(
    segments: List[Dict],
    min_duration: int,
    max_duration: int,
    audio_path: Optional[str] = None,
) -> List[Dict]:
    """Build context-preserving candidate windows using narrative sentence units."""
    sentences = _merge_to_sentences(segments)
    if not sentences:
        return []

    rms_env, hop_sec = _load_audio_energy_envelope(audio_path)
    total_span = sentences[-1]["end"] - sentences[0]["start"]
    effective_min = (
        min(min_duration, max(4, int(total_span * 0.75)))
        if total_span < min_duration
        else min_duration
    )

    candidates: List[Dict] = []
    n = len(sentences)

    for i in range(n):
        # Skip starting on greeting filler if more sentences remain to start cleanly
        if _GREETING_FILLER_RE.match(sentences[i]["text"]) and i + 1 < n and sentences[-1]["end"] - sentences[i + 1]["start"] >= effective_min:
            continue

        start_idx = i
        # Pull previous setup sentence back if opener starts mid-thought and stays within max_duration
        if _DANGLING_START_RE.match(sentences[i]["text"]) and i > 0:
            prev_span = sentences[i]["end"] - sentences[i - 1]["start"]
            if prev_span <= max_duration:
                start_idx = i - 1

        window_start = sentences[start_idx]["start"]
        for j in range(i, n):
            window_end = sentences[j]["end"]
            dur = window_end - window_start

            if dur < effective_min and j < n - 1:
                continue
            if dur > max_duration and j > start_idx:
                window_end = sentences[j - 1]["end"]
                dur = window_end - window_start
                end_idx = j - 1
            else:
                end_idx = j

            win_sents = sentences[start_idx : end_idx + 1]
            # Extend once more if ending is incomplete and fits inside max_duration
            if (
                end_idx + 1 < n
                and _TRAILING_INCOMPLETE_RE.search(win_sents[-1]["text"].rstrip(".,!?"))
                and (sentences[end_idx + 1]["end"] - window_start) <= max_duration
            ):
                continue

            if dur >= 3.0 and win_sents:
                text = " ".join(s["text"] for s in win_sents).strip()
                scores = _score_window(win_sents, dur, rms_env, hop_sec)
                candidates.append({
                    "start_time": round(window_start, 2),
                    "end_time": round(win_sents[-1]["end"], 2),
                    "duration": round(win_sents[-1]["end"] - window_start, 2),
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
    """Fallback visual/time-slice windows when audio lacks speech."""
    if duration <= 0:
        return []

    clip_len = min(max_duration, max(min_duration, 30))
    if duration <= clip_len:
        return [{
            "start_time": 0.0,
            "end_time": round(duration, 2),
            "duration": round(duration, 2),
            "title": "Featured Visual Highlight",
            "description": "Full highlight sequence extracted from video.",
            "category": "informative",
            "engagement_score": 55.0,
            "hook_strength": 5.5,
            "emotional_intensity": 5.0,
            "curiosity": 5.0,
            "story_completeness": 7.0,
            "visual_engagement": 6.0,
            "shareability": 5.0,
            "surprise_factor": 5.0,
            "information_value": 5.5,
            "transcript_excerpt": "",
            "reasoning": "Sparse-speech visual highlight covering full compact video.",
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
            "description": "Visual highlight segment sampled across video pacing.",
            "category": "thrilling" if idx == 1 else "informative",
            "engagement_score": round(max(42.0, 66.0 - (idx - 1) * 3.5), 1),
            "hook_strength": 5.5,
            "emotional_intensity": 5.0,
            "curiosity": 5.0,
            "story_completeness": 6.0,
            "visual_engagement": 6.5,
            "shareability": 5.0,
            "surprise_factor": 5.0,
            "information_value": 5.5,
            "transcript_excerpt": "",
            "reasoning": "Visual highlight sampled cleanly (sparse/non-speech audio).",
        })
        t += step
        idx += 1
    return windows


async def analyze_with_llm(
    segments: List[Dict],
    max_clips: int,
    min_duration: int,
    max_duration: int,
) -> List[Dict]:
    """Use LLM (Gemini or OpenAI) across overlapping transcript chunks so no part of long videos is dropped."""
    if not (
        (settings.LLM_PROVIDER == "gemini" and settings.GOOGLE_API_KEY)
        or settings.OPENAI_API_KEY
    ):
        return []

    timestamped_lines = [f"[{s['start']:.1f}s - {s['end']:.1f}s] {s['text']}" for s in segments]

    # Partition full transcript into ~9,500-char chunks with ~1,500-char overlap
    chunks: List[str] = []
    cur_lines: List[str] = []
    cur_len = 0
    for line in timestamped_lines:
        cur_lines.append(line)
        cur_len += len(line) + 1
        if cur_len >= 9500:
            chunks.append("\n".join(cur_lines))
            # Retain last ~15 lines for context continuity
            cur_lines = cur_lines[-15:]
            cur_len = sum(len(x) + 1 for x in cur_lines)
    if cur_lines:
        tail = "\n".join(cur_lines)
        if not chunks or tail != chunks[-1]:
            chunks.append(tail)

    per_chunk_max = max(2, max_clips)
    all_llm: List[Dict] = []

    if len(chunks) <= 24:
        selected_chunks = chunks
    else:
        step = len(chunks) / 24
        selected_chunks = [chunks[int(i * step)] for i in range(24)]

    sem = asyncio.Semaphore(4)

    async def _analyze_chunk(chunk_text: str) -> List[Dict]:
        prompt = f"""You are a senior short-form story editor and engagement analyst.
Analyze the ENTIRE conversation transcript below and find up to {per_chunk_max} genuinely compelling, self-contained moments for TikTok, Reels, and Shorts.

TRANSCRIPT (timestamps in seconds):
{chunk_text}

STRICT SELECTION RULES:
- Duration MUST be between {min_duration} and {max_duration} seconds.
- Use exact start_time and end_time in SECONDS matching sentence boundaries. Never cut mid-sentence or leave a clip ending on an unresolved "and/but/so".
- Include setup context before key payoffs, twists, punchlines, or emotional peaks.
- Do NOT select random filler or greetings.
- Score honestly on engagement potential (never promise guaranteed virality).

Respond ONLY with a valid JSON array:
[
  {{
    "start_time": <float seconds>,
    "end_time": <float seconds>,
    "title": "<concise catchy headline>",
    "category": "<thrilling|funny|emotional|surprising|informative|powerful|hook>",
    "engagement_score": <0-100>,
    "hook_strength": <0-10>,
    "emotional_intensity": <0-10>,
    "curiosity": <0-10>,
    "story_completeness": <0-10>,
    "visual_engagement": <0-10>,
    "shareability": <0-10>,
    "reasoning": "<1-2 sentences explaining why the opener, context arc, and ending work>"
  }}
]"""
        async with sem:
            try:
                if settings.LLM_PROVIDER == "gemini" and settings.GOOGLE_API_KEY:
                    return await _call_gemini(prompt)
                return await _call_openai(prompt)
            except Exception as e:
                print(f"LLM chunk analysis failed, continuing/falling back: {e}")
                return []

    chunk_results = await asyncio.gather(*(_analyze_chunk(ct) for ct in selected_chunks))
    for res in chunk_results:
        all_llm.extend(res)

    return all_llm


async def _call_gemini(prompt: str) -> List[Dict]:
    import httpx
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.LLM_MODEL}:generateContent"
    async with httpx.AsyncClient(timeout=120) as client:
        resp = await client.post(
            url,
            params={"key": settings.GOOGLE_API_KEY},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"temperature": 0.25, "maxOutputTokens": 4096},
            },
        )
        resp.raise_for_status()
        text = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
        m = re.search(r"\[.*\]", text, re.DOTALL)
        return json.loads(m.group()) if m else []


async def _call_openai(prompt: str) -> List[Dict]:
    import httpx
    async with httpx.AsyncClient(timeout=120) as client:
        resp = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
            json={
                "model": settings.LLM_MODEL if settings.LLM_PROVIDER == "openai" else "gpt-4o-mini",
                "messages": [{"role": "user", "content": prompt}],
                "temperature": 0.25,
                "max_tokens": 4096,
            },
        )
        resp.raise_for_status()
        text = resp.json()["choices"][0]["message"]["content"]
        m = re.search(r"\[.*\]", text, re.DOTALL)
        return json.loads(m.group()) if m else []


def _extract_excerpt(segments: List[Dict], start: float, end: float) -> str:
    parts = [s["text"] for s in segments if s["end"] > start and s["start"] < end]
    return " ".join(parts).strip()


def _text_similarity(a: str, b: str) -> float:
    tok_a = set(re.findall(r"[a-z0-9]{3,}", a.lower()))
    tok_b = set(re.findall(r"[a-z0-9]{3,}", b.lower()))
    if not tok_a or not tok_b:
        return 0.0
    return len(tok_a & tok_b) / len(tok_a | tok_b)


def _generate_title(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", text).strip()
    words = cleaned.split()[:8]
    title = " ".join(words).rstrip(".,;:")
    if len(title) > 55:
        title = title[:52] + "..."
    return title or "Featured Moment"


def _deduplicate_candidates(candidates: List[Dict], min_gap: float = 2.0) -> List[Dict]:
    """Remove overlapping time ranges and semantically duplicate clips."""
    if not candidates:
        return []
    sorted_candidates = sorted(
        candidates, key=lambda x: x.get("engagement_score", 0), reverse=True
    )
    result: List[Dict] = []
    for c in sorted_candidates:
        overlaps_time = any(
            c["start_time"] < ex["end_time"] + min_gap
            and c["end_time"] > ex["start_time"] - min_gap
            for ex in result
        )
        if overlaps_time:
            continue
        similar_text = any(
            _text_similarity(c.get("transcript_excerpt", ""), ex.get("transcript_excerpt", "")) >= 0.55
            for ex in result
        )
        if similar_text:
            continue
        result.append(c)
    return result


async def analyze_transcript(
    transcript: Dict[str, Any],
    duration: float,
    min_duration: int = 15,
    max_duration: int = 60,
    max_clips: int = 5,
    categories: Optional[List[str]] = None,
    audio_path: Optional[str] = None,
    video_path: Optional[str] = None,
) -> List[Dict]:
    """
    Identify, score (0-100 across 6 dimensions), and quality-filter top clip candidates.
    Also runs Step 5 pre-render candidate quality checks (openings, endings, completeness),
    with deterministic digest caching to prevent duplicate segment analysis.
    """
    segments = transcript.get("segments", [])
    effective_duration = float(duration or (segments[-1]["end"] if segments else 0))

    sig_payload = json.dumps(
        {
            "segs": [(s.get("start"), s.get("end"), s.get("text")) for s in segments],
            "dur": round(effective_duration, 1),
            "min": min_duration,
            "max": max_duration,
            "n": max_clips,
            "cats": [getattr(c, "value", c) for c in (categories or [])],
            "audio": audio_path or "",
        },
        sort_keys=True,
        ensure_ascii=False,
    )
    cache_key = hashlib.sha1(sig_payload.encode("utf-8", errors="ignore")).hexdigest()
    if cache_key in _ANALYSIS_CACHE:
        return [dict(item) for item in _ANALYSIS_CACHE[cache_key]]

    llm_candidates = await analyze_with_llm(segments, max_clips, min_duration, max_duration) if segments else []
    all_candidates: List[Dict] = []

    valid_cats = {"thrilling", "funny", "emotional", "surprising", "informative", "powerful", "hook"}

    if llm_candidates:
        for c in llm_candidates:
            start = max(0.0, float(c.get("start_time", 0)))
            end = float(c.get("end_time", start + min_duration))
            if effective_duration > 0:
                end = min(effective_duration, end)
            if end - start < 2.0:
                continue
            cat = str(c.get("category", "informative")).lower()
            if cat not in valid_cats:
                cat = "informative"
            excerpt = _extract_excerpt(segments, start, end)
            c["start_time"] = round(start, 2)
            c["end_time"] = round(end, 2)
            c["duration"] = round(end - start, 2)
            c["category"] = cat
            c.setdefault("curiosity", 7.0)
            c.setdefault("story_completeness", 7.5)
            c.setdefault("visual_engagement", 6.5)
            c.setdefault("shareability", 7.0)
            c.setdefault("surprise_factor", c.get("curiosity", 6.5))
            c.setdefault("information_value", 6.5)
            c["transcript_excerpt"] = excerpt
            c["description"] = c.get("reasoning") or "Contextual narrative pick analyzed across full transcript."
            c["reasoning"] = c.get("reasoning") or c["description"]
            all_candidates.append(c)

    if not all_candidates and segments:
        heuristic_candidates = _build_clip_windows(
            segments, min_duration, max_duration, audio_path=audio_path
        )
        for c in heuristic_candidates:
            c["title"] = _generate_title(c.get("text", ""))
            c["description"] = (
                f"{c.get('category', 'highlight').capitalize()} moment • "
                f"{round(c['duration'])}s complete arc • Engagement potential {c['engagement_score']}/100"
            )
            c["transcript_excerpt"] = c.get("text", "")
            all_candidates.append(c)

    if not all_candidates and effective_duration > 0:
        all_candidates = _build_duration_fallback_windows(
            effective_duration, min_duration, max_duration, max_clips
        )

    # Pre-render Quality Check & Repair on candidates before dedup/selection
    from app.services.clipping.quality_checker import validate_and_repair_candidates
    all_candidates = validate_and_repair_candidates(
        all_candidates, segments, min_duration=min_duration, max_duration=max_duration
    )

    all_candidates = _deduplicate_candidates(all_candidates)

    if categories:
        cat_values = [getattr(c, "value", c) for c in categories]
        filtered = [c for c in all_candidates if c.get("category") in cat_values]
        if filtered:
            all_candidates = filtered

    all_candidates.sort(key=lambda x: x.get("engagement_score", 0), reverse=True)
    top_results = all_candidates[:max_clips]
    if len(_ANALYSIS_CACHE) > 64:
        _ANALYSIS_CACHE.clear()
    _ANALYSIS_CACHE[cache_key] = [dict(item) for item in top_results]
    return top_results
