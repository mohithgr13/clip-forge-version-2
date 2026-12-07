"""Retention rubric for editorial estimates, kept distinct from view analytics."""
import re
from math import isfinite

WEIGHTS = {
    "hook": 20,
    "audience_interest": 20,
    "context": 20,
    "retention": 15,
    "entertainment": 10,
    "payoff": 10,
    "media_quality": 5,
}
RETENTION_PHASES = ("first_3_seconds", "first_5_seconds", "middle", "ending")
def _rating(value, default=0.0, upper=10.0):
    try:
        score = float(value)
    except (ValueError, TypeError):
        return default
    return max(0.0, min(upper, score)) if isfinite(score) else default


def _normalized(text):
    return " ".join(re.findall(r"\w+", str(text).casefold()))


def apply_retention_rubric(candidate, *, scene_cuts):
    """Rate a validated range using model judgments or a labeled local estimate."""
    source_ratings = candidate.pop("editorial_ratings", {})
    source_ratings = source_ratings if isinstance(source_ratings, dict) else {}
    proposed_phases = source_ratings.get("phases", {})
    proposed_phases = proposed_phases if isinstance(proposed_phases, dict) else {}
    original = _rating(candidate.get("engagement_score"), upper=100.0) / 10
    fallbacks = {
        "hook": _rating(candidate.get("hook_strength"), original),
        "audience_interest": max(_rating(candidate.get("information_value")), _rating(candidate.get("curiosity")), original),
        "context": _rating(candidate.get("story_completeness"), original),
        "retention": original,
        "entertainment": _rating(candidate.get("emotional_intensity"), original),
        "payoff": _rating(candidate.get("story_completeness"), original),
    }
    phases = {
        name: _rating(proposed_phases.get(name), fallback)
        for name, fallback in zip(RETENTION_PHASES, (
            fallbacks["hook"], _rating(candidate.get("curiosity"), original), original, fallbacks["payoff"],
        ))
    }
    ratings = {key: _rating(source_ratings.get(key), value) for key, value in fallbacks.items()}
    ratings["hook"] = phases["first_3_seconds"]
    ratings["retention"] = sum(phases.values()) / len(phases)
    ratings["payoff"] = phases["ending"]
    points = {key: round(ratings[key] * weight / 10, 1) for key, weight in WEIGHTS.items() if key != "media_quality"}
    points["media_quality"] = None
    quote = str(candidate.pop("hook_quote", "") or "").strip()
    source_text = f" {_normalized(candidate.get('transcript_excerpt', ''))} "
    normalized_quote = _normalized(quote)
    if not normalized_quote or f" {normalized_quote} " not in source_text:
        quote = ""

    note = candidate.pop("hook_suggestion", "")
    normalized_note = _normalized(note) if isinstance(note, str) else ""
    hook_suggestion = note.strip()[:180] if quote and normalized_note and f" {normalized_note} " in source_text else ""
    proposed_keywords = candidate.pop("keywords", [])
    source_words = set(source_text.split())
    keywords = list(dict.fromkeys(
        word for value in (proposed_keywords[:12] if isinstance(proposed_keywords, list) else [])
        if isinstance(value, str) and (word := _normalized(value)) in source_words and len(word) > 2
    ))[:5]
    details = {
        "keywords": keywords,
        "score_basis": "model_estimate" if source_ratings else "local_estimate",
        "score_breakdown": points,
        "retention_phases": phases,
        "hook_quote": quote[:220],
        "hook_suggestion": hook_suggestion,
        "scene_changes": sum(candidate["start_time"] < t < candidate["end_time"] for t in scene_cuts),
        "review_status": "pending",
    }
    candidate["editorial"] = details
    for key, default in {
        "hook_strength": ratings["hook"],
        "emotional_intensity": ratings["entertainment"],
        "curiosity": phases["first_5_seconds"],
        "story_completeness": ratings["context"],
        "visual_engagement": phases["middle"],
        "shareability": ratings["audience_interest"],
        "surprise_factor": 0.0,
        "information_value": 0.0,
    }.items():
        candidate[key] = _rating(candidate.get(key), default)
    candidate["engagement_score"] = round(sum(value for value in points.values() if value is not None), 1)
    return candidate


def add_measured_media_quality(candidate):
    """Award the media points only after real render validation."""
    details = candidate.get("editorial")
    if not details or not details.get("score_breakdown"):
        return
    checks = (candidate.get("quality_report") or {}).get("checks", {})
    points = {**details["score_breakdown"], "media_quality": (
        (2.5 if checks.get("correct_framing") else 0)
        + (2.5 if checks.get("clear_audio") else 0)
    )}
    candidate["editorial"] = {**details, "score_breakdown": points}
    candidate["engagement_score"] = round(sum(value for value in points.values() if value is not None), 1)
