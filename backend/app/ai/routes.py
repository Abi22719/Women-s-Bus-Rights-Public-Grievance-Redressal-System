"""AI complaint classification, evaluation report, and human-review workflow blueprint."""

from datetime import datetime, timezone
from flask import Blueprint, current_app, g, request
from app.common.audit import record_audit_log
from app.ai.classifier import load_evaluation_report
from app.ai.preprocess import CANONICAL_CATEGORIES
from app.ai.service import (
    analyze_complaint_text,
    classify_complaint_text,
    get_ai_classification_for_complaint,
    get_ai_status_payload,
    save_ai_prediction,
)
from app.ai.train import train_and_evaluate
from app.common.decorators import require_roles
from app.common.responses import success_response
from app.database import query_one, run_in_transaction
from app.errors import AuthorizationError, NotFoundError, ValidationError

ai_bp = Blueprint("ai", __name__, url_prefix="/api/v1/ai")


@ai_bp.get("/status")
def get_ai_status():
    payload = get_ai_status_payload()
    payload["provider"] = current_app.config.get("AI_PROVIDER", "sklearn")
    return success_response(data=payload, message="AI classification service ready.")


@ai_bp.post("/triage-preview")
def triage_preview():
    body = request.get_json(silent=True) or {}
    text = (body.get("text") or "").strip()
    if len(text) < 5:
        raise ValidationError(
            "Please provide at least 5 characters of complaint text.",
            details={"field": "text"},
        )

    result = analyze_complaint_text(text, model_version=current_app.config["AI_MODEL_NAME"])
    return success_response(data=result, message="AI triage preview generated.")


@ai_bp.post("/classify")
def classify_complaint():
    """Classify English or Tamil complaint description using the Scikit-learn pipeline."""
    body = request.get_json(silent=True) or {}
    text = (body.get("text") or body.get("description") or "").strip()
    if len(text) < 5:
        raise ValidationError(
            "Please provide at least 5 characters of complaint description to classify.",
            details={"field": "text"},
        )

    context = {
        "boarding_stop": body.get("boarding_stop"),
        "route_number": body.get("route_number"),
    }
    provider = (body.get("provider") or "").strip() or None
    result = classify_complaint_text(text, context=context, provider=provider)
    return success_response(data=result, message="Complaint classified successfully.")


@ai_bp.get("/evaluation-report")
@require_roles("officer", "admin")
def get_evaluation_report():
    """Return Scikit-learn model evaluation metrics generated from synthetic bilingual corpus."""
    report = load_evaluation_report()
    if report is None:
        report = train_and_evaluate(save_artifacts=False)
    return success_response(data=report, message="AI model evaluation report retrieved.")


@ai_bp.post("/complaints/<tracking_code>/review")
@require_roles("officer", "admin")
def review_ai_classification(tracking_code: str):
    """Allow an authorized reviewer (Admin or assigned Officer) to confirm or override AI suggestion."""
    code = tracking_code.strip().upper()
    complaint = query_one(
        "SELECT id, tracking_code, category, description, boarding_stop, assigned_officer_id "
        "FROM complaints WHERE tracking_code = %s LIMIT 1",
        (code,),
    )
    if not complaint:
        raise NotFoundError(f"No complaint found for tracking code '{tracking_code}'.")

    actor = g.current_actor
    if actor["role"] == "officer":
        assigned_id = complaint.get("assigned_officer_id")
        if assigned_id is None or int(assigned_id) != int(actor["user_id"]):
            raise AuthorizationError("Officers can only review AI suggestions on assigned complaints.")

    body = request.get_json(silent=True) or {}
    decision = (body.get("decision") or "").strip().lower()
    requested_category = (body.get("final_category") or "").strip()
    remarks = (body.get("remarks") or "").strip()

    if decision not in {"confirmed", "overridden"}:
        raise ValidationError(
            "Human decision must be 'confirmed' or 'overridden'.",
            details={"field": "decision"},
        )

    existing_ai = get_ai_classification_for_complaint(int(complaint["id"]))
    if existing_ai is None:
        pred = classify_complaint_text(
            complaint.get("description") or "",
            context={"boarding_stop": complaint.get("boarding_stop")},
        )
        save_ai_prediction(None, int(complaint["id"]), complaint.get("category") or pred["suggested_category"], pred)
        existing_ai = get_ai_classification_for_complaint(int(complaint["id"]))

    suggested_cat = existing_ai["suggested_category"]
    if decision == "confirmed":
        final_cat = requested_category or suggested_cat
        if final_cat not in CANONICAL_CATEGORIES:
            final_cat = suggested_cat
    else:
        if requested_category not in CANONICAL_CATEGORIES:
            raise ValidationError(
                "Overriding AI suggestion requires a valid canonical category.",
                details={"field": "final_category", "allowed": list(CANONICAL_CATEGORIES)},
            )
        final_cat = requested_category

    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    actor_id = int(actor["user_id"])
    review_note = remarks or (
        f"Reviewer confirmed AI category '{final_cat}'."
        if decision == "confirmed"
        else f"Reviewer overrode AI category '{suggested_cat}' to '{final_cat}'."
    )

    def _op(cursor):
        cursor.execute(
            "UPDATE ai_triage_logs SET final_category = %s, human_decision = %s, "
            "reviewer_user_id = %s, review_remarks = %s, reviewed_at = %s "
            "WHERE id = %s",
            (final_cat, decision, actor_id, review_note, now_str, existing_ai["id"]),
        )
        cursor.execute(
            "UPDATE complaints SET category = %s, updated_at = %s WHERE id = %s",
            (final_cat, now_str, complaint["id"]),
        )
        record_audit_log(
            cursor,
            actor_id,
            "AI_REVIEW_DECISION",
            "complaint",
            complaint["tracking_code"],
            f"Human review ({decision}) for {complaint['tracking_code']}: {suggested_cat} -> {final_cat}",
            {
                "decision": decision,
                "suggested_category": suggested_cat,
                "final_category": final_cat,
                "remarks": review_note,
            },
        )

    run_in_transaction(_op)
    updated_ai = get_ai_classification_for_complaint(int(complaint["id"]))
    return success_response(
        data={
            "tracking_code": complaint["tracking_code"],
            "category": final_cat,
            "ai_classification": updated_ai,
        },
        message="Human review decision saved.",
    )
