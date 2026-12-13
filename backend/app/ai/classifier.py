"""Pluggable ML complaint classifier architecture (Scikit-learn baseline + Transformer adapter hook)."""

from __future__ import annotations

from abc import ABC, abstractmethod
import json
from pathlib import Path
import threading
import joblib

from app.ai.preprocess import (
    CANONICAL_CATEGORIES,
    CATEGORY_LABELS,
    DOMAIN_KEYWORDS,
    clean_text,
    detect_language,
    extract_keywords,
    generate_short_summary,
    infer_priority,
)

AI_DIR = Path(__file__).resolve().parent
BACKEND_DIR = AI_DIR.parent.parent
DEFAULT_DATASET_PATH = BACKEND_DIR / "data" / "synthetic_complaints_dataset.json"
DEFAULT_ARTIFACTS_DIR = AI_DIR / "artifacts"
DEFAULT_MODEL_PATH = DEFAULT_ARTIFACTS_DIR / "complaint_classifier.joblib"
DEFAULT_REPORT_PATH = DEFAULT_ARTIFACTS_DIR / "evaluation_report.json"

ADVISORY_NOTICE = (
    "AI classification is an assistive triage suggestion only and must never be treated "
    "as proof of misconduct. Final categorization requires authorized human review."
)

_CLASSIFIER_LOCK = threading.Lock()
_CACHED_CLASSIFIER: "BaseComplaintClassifier | None" = None


class BaseComplaintClassifier(ABC):
    """Abstract interface so Scikit-learn and future Multilingual Transformers share one contract."""

    provider: str = "base"
    model_version: str = "base-v1"

    @abstractmethod
    def predict(self, text: str, context: dict | None = None) -> dict:
        """Return suggested_category, confidence_score, priority, keywords, summary, and class probabilities."""


class TransformerClassifierAdapter(BaseComplaintClassifier):
    """Forward-compatible adapter slot for IndicBERT / XLM-RoBERTa multilingual transformers."""

    def __init__(self, model_name: str = "ai4bharat/indic-bert", fallback: BaseComplaintClassifier | None = None):
        self.provider = "transformer"
        self.model_version = model_name
        self._fallback = fallback

    def predict(self, text: str, context: dict | None = None) -> dict:
        if self._fallback is not None:
            result = self._fallback.predict(text, context=context)
            result["provider"] = f"transformer-fallback({self.model_version})"
            return result
        raise RuntimeError("Multilingual transformer backend requires weights and fallback model.")


class SklearnComplaintClassifier(BaseComplaintClassifier):
    """Bilingual (Tamil + English) TF-IDF (word + char_wb) + LogisticRegression baseline classifier."""

    def __init__(self, pipeline=None, model_version: str = "sklearn-tfidf-logreg-v1"):
        self.provider = "sklearn"
        self.model_version = model_version
        self._pipeline = pipeline or self._load_or_build_pipeline()

    @staticmethod
    def _load_or_build_pipeline():
        if DEFAULT_MODEL_PATH.is_file():
            try:
                loaded = joblib.load(DEFAULT_MODEL_PATH)
                if hasattr(loaded, "predict_proba"):
                    return loaded
            except Exception:
                pass
        from app.ai.train import build_sklearn_pipeline, load_synthetic_dataset

        texts, labels = load_synthetic_dataset(DEFAULT_DATASET_PATH)
        pipe = build_sklearn_pipeline()
        pipe.fit([clean_text(t) for t in texts], labels)
        return pipe

    def predict(self, text: str, context: dict | None = None) -> dict:
        raw_parts = [text or ""]
        if context:
            if context.get("boarding_stop"):
                raw_parts.append(str(context["boarding_stop"]))
        combined_raw = " ".join(p.strip() for p in raw_parts if p and p.strip())

        cleaned = clean_text(combined_raw)
        language = detect_language(combined_raw)

        classes = list(self._pipeline.classes_)
        raw_probs = self._pipeline.predict_proba([cleaned])[0]
        probs = {str(cls): float(p) for cls, p in zip(classes, raw_probs)}

        # Light bilingual domain cue calibration (adds small tie-break resilience on very short prompts)
        lowered = combined_raw.lower()
        keyword_hits = {
            cat: sum(1 for kw in DOMAIN_KEYWORDS.get(cat, []) if kw in lowered or kw in combined_raw)
            for cat in CANONICAL_CATEGORIES
        }
        blended = {}
        for cat in CANONICAL_CATEGORIES:
            base_p = probs.get(cat, 0.0)
            bonus = min(0.20, keyword_hits.get(cat, 0) * 0.05)
            blended[cat] = base_p + bonus
        total_b = sum(blended.values()) or 1.0
        norm_probs = {cat: round(val / total_b, 4) for cat, val in blended.items()}

        best_category = max(CANONICAL_CATEGORIES, key=lambda c: norm_probs.get(c, 0.0))
        confidence = round(min(0.99, max(0.35, norm_probs.get(best_category, 0.5))), 3)

        keywords = extract_keywords(combined_raw, category=best_category, top_k=6)
        priority = infer_priority(combined_raw, best_category)
        summary = generate_short_summary(text or combined_raw, best_category, language, keywords)

        return {
            "suggested_category": best_category,
            "suggested_category_label": CATEGORY_LABELS.get(best_category, best_category),
            "suggested_priority": priority,
            "confidence_score": confidence,
            "class_probabilities": norm_probs,
            "language_detected": language,
            "extracted_keywords": keywords,
            "summary": summary,
            "model_version": self.model_version,
            "provider": self.provider,
            "advisory_notice": ADVISORY_NOTICE,
        }


def get_classifier(provider: str = "sklearn", model_version: str = "sklearn-tfidf-logreg-v1") -> BaseComplaintClassifier:
    """Return cached active classifier instance, supporting future transformer swapping."""
    global _CACHED_CLASSIFIER
    normalized = (provider or "sklearn").strip().lower()
    with _CLASSIFIER_LOCK:
        if _CACHED_CLASSIFIER is None:
            _CACHED_CLASSIFIER = SklearnComplaintClassifier(model_version=model_version)
        if normalized == "transformer":
            return TransformerClassifierAdapter(fallback=_CACHED_CLASSIFIER)
        return _CACHED_CLASSIFIER


def reset_classifier_cache() -> None:
    global _CACHED_CLASSIFIER
    with _CLASSIFIER_LOCK:
        _CACHED_CLASSIFIER = None


def load_evaluation_report() -> dict | None:
    """Return latest generated Scikit-learn evaluation metrics JSON if available."""
    if DEFAULT_REPORT_PATH.is_file():
        try:
            return json.loads(DEFAULT_REPORT_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None
    return None
