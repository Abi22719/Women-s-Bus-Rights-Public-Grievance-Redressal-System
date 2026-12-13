"""AI triage, Scikit-learn classification, persistence, and human-review service."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import re
from flask import current_app

from app.ai.classifier import (
    ADVISORY_NOTICE,
    get_classifier,
    load_evaluation_report,
)
from app.ai.preprocess import (
    CANONICAL_CATEGORIES,
    CATEGORY_LABELS,
    LEGACY_TO_CANONICAL,
    detect_language,
    extract_keywords,
    generate_short_summary,
)
from app.database import execute_write, query_one

LEGACY_CATEGORY_KEYWORDS = {
    "harassment": [
        "harass", "abuse", "assault", "touch", "threat", "stalk",
        "துன்புறுத்தல்", "தொந்தரவு", "மிரட்டல்", "அத்துமீறல்",
    ],
    "free_bus_refusal": [
        "free bus", "zero ticket", "pink bus", "vidiyal", "pass refused",
        "இலவச", "பயணச் சீட்டு", "கட்டணம்", "விடியல்",
    ],
    "seat_denial": [
        "seat", "reserved", "sit", "front row",
        "இருக்கை", "ஒதுக்கீடு", "உட்கார",
    ],
    "bus_skip": [
        "did not stop", "didn't stop", "skipped", "passed stop",
        "நிற்காமல்", "நிறுத்தத்தில்", "விட்டுச் சென்றது",
    ],
    "safety_lighting": [
        "dark", "light", "lamp", "unsafe stop", "night",
        "விளக்கு", "இருட்டு", "பாதுகாப்பு",
    ],
}


def _now_utc_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _iso_utc(value) -> str | None:
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        text = value.isoformat()
        return f"{text}Z" if value.tzinfo is None else text
    return str(value)


def classify_complaint_text(
    text: str,
    context: dict | None = None,
    provider: str | None = None,
    model_version: str | None = None,
) -> dict:
    """Classify English/Tamil complaint text using the active ML classifier adapter."""
    active_provider = provider or "sklearn"
    active_model = model_version or "sklearn-tfidf-logreg-v1"
    try:
        if current_app:
            active_provider = provider or current_app.config.get("AI_PROVIDER", "sklearn")
            if active_model == "sklearn-tfidf-logreg-v1":
                cfg_model = current_app.config.get("AI_MODEL_NAME")
                if cfg_model and "triage" not in str(cfg_model):
                    active_model = cfg_model
    except RuntimeError:
        pass

    classifier = get_classifier(provider=active_provider, model_version=active_model)
    return classifier.predict(text, context=context)


def analyze_complaint_text(text: str, model_version: str = "triage-baseline-v1") -> dict:
    """Module 1/3 triage-preview compatible analyzer enriched with ML summary and keywords."""
    normalized = (text or "").lower()
    language = detect_language(text or "")

    best_category = "conductor_misconduct"
    best_hits = 0
    for category, keywords in LEGACY_CATEGORY_KEYWORDS.items():
        hits = sum(1 for kw in keywords if kw in normalized or kw in (text or ""))
        if hits > best_hits:
            best_hits = hits
            best_category = category

    if best_category == "harassment":
        priority = "critical"
    elif best_category in {"free_bus_refusal", "bus_skip"}:
        priority = "high"
    else:
        priority = "medium"

    legacy_confidence = min(0.95, round(0.55 + (best_hits * 0.12), 2))
    ml_result = classify_complaint_text(text)

    canonical_cat = LEGACY_TO_CANONICAL.get(best_category, ml_result["suggested_category"])
    return {
        "suggested_category": best_category,
        "canonical_category": canonical_cat,
        "canonical_category_label": CATEGORY_LABELS.get(canonical_cat, canonical_cat),
        "suggested_priority": priority,
        "language_detected": language,
        "confidence_score": legacy_confidence,
        "ml_confidence_score": ml_result["confidence_score"],
        "extracted_keywords": ml_result["extracted_keywords"],
        "summary": ml_result["summary"],
        "model_version": model_version,
        "advisory_notice": ADVISORY_NOTICE,
    }


def save_ai_prediction(
    cursor_or_none,
    complaint_id: int,
    chosen_category: str,
    prediction: dict,
) -> int:
    """Persist AI suggestion, confidence, keywords, summary, and initial pending review state."""
    keywords_json = json.dumps(prediction.get("extracted_keywords") or [], ensure_ascii=False)
    now_str = _now_utc_str()
    sql = (
        "INSERT INTO ai_triage_logs "
        "(complaint_id, suggested_category, suggested_priority, confidence_score, language_detected, "
        "extracted_keywords, ai_summary, model_version, final_category, human_decision, created_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'pending', %s)"
    )
    params = (
        int(complaint_id),
        str(prediction.get("suggested_category") or "other_bus_issue")[:64],
        str(prediction.get("suggested_priority") or "medium"),
        round(float(prediction.get("confidence_score") or 0.5), 3),
        str(prediction.get("language_detected") or "en")[:16],
        keywords_json,
        str(prediction.get("summary") or "")[:1000],
        str(prediction.get("model_version") or "sklearn-tfidf-logreg-v1")[:64],
        str(chosen_category)[:64],
        now_str,
    )
    if cursor_or_none is not None:
        cursor_or_none.execute(sql, params)
        return int(cursor_or_none.lastrowid or 0)
    return int(execute_write(sql, params) or 0)


def serialize_ai_log(row: dict | None) -> dict | None:
    if not row:
        return None
    raw_kw = row.get("extracted_keywords")
    if isinstance(raw_kw, list):
        keywords = raw_kw
    elif raw_kw:
        try:
            keywords = json.loads(raw_kw)
        except (TypeError, json.JSONDecodeError):
            keywords = [k.strip() for k in str(raw_kw).split(",") if k.strip()]
    else:
        keywords = []

    suggested_cat = row.get("suggested_category") or "other_bus_issue"
    final_cat = row.get("final_category") or suggested_cat
    return {
        "id": int(row["id"]) if row.get("id") is not None else None,
        "complaint_id": int(row["complaint_id"]) if row.get("complaint_id") is not None else None,
        "suggested_category": suggested_cat,
        "suggested_category_label": CATEGORY_LABELS.get(suggested_cat, suggested_cat),
        "suggested_priority": row.get("suggested_priority") or "medium",
        "confidence_score": float(row.get("confidence_score") or 0.0),
        "language_detected": row.get("language_detected") or "en",
        "extracted_keywords": keywords,
        "summary": row.get("ai_summary") or "",
        "model_version": row.get("model_version") or "sklearn-tfidf-logreg-v1",
        "final_category": final_cat,
        "final_category_label": CATEGORY_LABELS.get(final_cat, final_cat),
        "human_decision": row.get("human_decision") or "pending",
        "reviewer_user_id": int(row["reviewer_user_id"]) if row.get("reviewer_user_id") is not None else None,
        "reviewer_name": row.get("reviewer_name"),
        "review_remarks": row.get("review_remarks"),
        "reviewed_at": _iso_utc(row.get("reviewed_at")),
        "created_at": _iso_utc(row.get("created_at")),
        "advisory_notice": ADVISORY_NOTICE,
    }


def get_ai_classification_for_complaint(complaint_id: int) -> dict | None:
    """Fetch latest saved AI prediction and human reviewer decision for a complaint."""
    row = query_one(
        "SELECT atl.*, u.full_name AS reviewer_name "
        "FROM ai_triage_logs atl "
        "LEFT JOIN users u ON u.id = atl.reviewer_user_id "
        "WHERE atl.complaint_id = %s ORDER BY atl.id DESC LIMIT 1",
        (int(complaint_id),),
    )
    return serialize_ai_log(row)


def get_ai_status_payload() -> dict:
    report = load_evaluation_report()
    return {
        "provider": "sklearn",
        "model": "sklearn-tfidf-logreg-v1",
        "supported_languages": ["en", "ta"],
        "canonical_categories": [
            {"id": cat, "label": CATEGORY_LABELS[cat]} for cat in CANONICAL_CATEGORIES
        ],
        "transformer_ready": True,
        "evaluation_summary": (
            {
                "holdout_accuracy": report.get("holdout_accuracy"),
                "cv_5fold_mean_accuracy": report.get("cv_5fold_mean_accuracy"),
                "macro_f1": report.get("macro_f1"),
                "dataset_samples": report.get("dataset_samples"),
            }
            if report
            else None
        ),
        "advisory_notice": ADVISORY_NOTICE,
        "ready": True,
    }
