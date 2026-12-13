"""Standardized JSON response helpers for all API endpoints."""

from flask import jsonify


def success_response(data=None, message: str = "OK", status_code: int = 200, meta: dict | None = None):
    payload = {
        "success": True,
        "message": message,
        "data": data if data is not None else {},
    }
    if meta is not None:
        payload["meta"] = meta
    return jsonify(payload), status_code


def error_response(
    message: str,
    code: str = "API_ERROR",
    status_code: int = 400,
    details: dict | list | None = None,
):
    payload = {
        "success": False,
        "error": {
            "code": code,
            "message": message,
            "details": details,
        },
    }
    return jsonify(payload), status_code
