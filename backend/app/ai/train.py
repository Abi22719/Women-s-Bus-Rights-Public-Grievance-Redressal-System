"""Model training and evaluation script for the Module 13 bilingual Scikit-learn classifier."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import FeatureUnion, Pipeline

from app.ai.classifier import (
    DEFAULT_ARTIFACTS_DIR,
    DEFAULT_DATASET_PATH,
    DEFAULT_MODEL_PATH,
    DEFAULT_REPORT_PATH,
    reset_classifier_cache,
)
from app.ai.preprocess import CANONICAL_CATEGORIES, clean_text


def load_synthetic_dataset(dataset_path: Path = DEFAULT_DATASET_PATH) -> tuple[list[str], list[str]]:
    """Load non-PII synthetic English + Tamil complaint samples."""
    rows = json.loads(Path(dataset_path).read_text(encoding="utf-8"))
    texts = [str(r["text"]) for r in rows if r.get("category") in CANONICAL_CATEGORIES and r.get("text")]
    labels = [str(r["category"]) for r in rows if r.get("category") in CANONICAL_CATEGORIES and r.get("text")]
    return texts, labels


def build_sklearn_pipeline() -> Pipeline:
    """Build bilingual TF-IDF (word + Tamil/English char_wb) + LogisticRegression classifier."""
    features = FeatureUnion(
        [
            (
                "word_tfidf",
                TfidfVectorizer(
                    ngram_range=(1, 2),
                    sublinear_tf=True,
                    token_pattern=r"(?u)[\w\u0B80-\u0BFF]{2,}",
                ),
            ),
            (
                "char_tfidf",
                TfidfVectorizer(
                    analyzer="char_wb",
                    ngram_range=(3, 5),
                    sublinear_tf=True,
                ),
            ),
        ]
    )
    return Pipeline(
        [
            ("features", features),
            (
                "clf",
                LogisticRegression(
                    max_iter=1500,
                    C=3.0,
                    class_weight="balanced",
                    random_state=42,
                ),
            ),
        ]
    )


def train_and_evaluate(
    dataset_path: Path = DEFAULT_DATASET_PATH,
    model_path: Path = DEFAULT_MODEL_PATH,
    report_path: Path = DEFAULT_REPORT_PATH,
    save_artifacts: bool = True,
) -> dict:
    """Clean synthetic data, evaluate via holdout + 5-fold CV, fit final model, and persist report."""
    raw_texts, labels = load_synthetic_dataset(dataset_path)
    cleaned_texts = [clean_text(t) for t in raw_texts]

    X_train, X_test, y_train, y_test = train_test_split(
        cleaned_texts,
        labels,
        test_size=0.25,
        random_state=42,
        stratify=labels,
    )

    eval_pipe = build_sklearn_pipeline()
    eval_pipe.fit(X_train, y_train)
    y_pred = eval_pipe.predict(X_test)

    holdout_accuracy = round(float(accuracy_score(y_test, y_pred)), 4)
    class_rep = classification_report(
        y_test,
        y_pred,
        labels=list(CANONICAL_CATEGORIES),
        output_dict=True,
        zero_division=0,
    )
    cm = confusion_matrix(y_test, y_pred, labels=list(CANONICAL_CATEGORIES)).tolist()

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    cv_scores = cross_val_score(build_sklearn_pipeline(), cleaned_texts, labels, cv=cv, scoring="accuracy")

    # Fit final production artifact on full curated dataset
    final_pipe = build_sklearn_pipeline()
    final_pipe.fit(cleaned_texts, labels)

    report = {
        "model_version": "sklearn-tfidf-logreg-v1",
        "provider": "sklearn",
        "dataset_samples": len(cleaned_texts),
        "train_samples": len(X_train),
        "test_samples": len(X_test),
        "categories": list(CANONICAL_CATEGORIES),
        "holdout_accuracy": holdout_accuracy,
        "cv_5fold_mean_accuracy": round(float(cv_scores.mean()), 4),
        "cv_5fold_std": round(float(cv_scores.std()), 4),
        "macro_f1": round(float(class_rep["macro avg"]["f1-score"]), 4),
        "weighted_f1": round(float(class_rep["weighted avg"]["f1-score"]), 4),
        "per_class": {
            cat: {
                "precision": round(float(class_rep[cat]["precision"]), 4),
                "recall": round(float(class_rep[cat]["recall"]), 4),
                "f1": round(float(class_rep[cat]["f1-score"]), 4),
                "support": int(class_rep[cat]["support"]),
            }
            for cat in CANONICAL_CATEGORIES
        },
        "confusion_matrix": cm,
        "privacy_guarantee": "Trained exclusively on synthetic, anonymized bilingual corpus (zero passenger PII).",
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }

    if save_artifacts:
        DEFAULT_ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
        model_path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(final_pipe, model_path)
        report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
        reset_classifier_cache()

    return report


if __name__ == "__main__":
    metrics = train_and_evaluate(save_artifacts=True)
    print(json.dumps(metrics, indent=2, ensure_ascii=False))
