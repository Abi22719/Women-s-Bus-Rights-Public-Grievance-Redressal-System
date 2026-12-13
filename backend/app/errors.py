"""Centralized exceptions and Flask error handlers."""

from flask import current_app
from werkzeug.exceptions import HTTPException
from app.common.responses import error_response


class APIError(Exception):
    """Base application API error with HTTP status and machine-readable code."""

    def __init__(
        self,
        message: str,
        status_code: int = 400,
        code: str = "BAD_REQUEST",
        details: dict | list | None = None,
    ):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code
        self.details = details


class ValidationError(APIError):
    def __init__(self, message: str = "Validation failed", details: dict | list | None = None):
        super().__init__(message=message, status_code=422, code="VALIDATION_ERROR", details=details)


class AuthenticationError(APIError):
    def __init__(self, message: str = "Authentication required", code: str = "UNAUTHORIZED"):
        super().__init__(message=message, status_code=401, code=code)


class AuthorizationError(APIError):
    def __init__(self, message: str = "Insufficient permissions for this resource"):
        super().__init__(message=message, status_code=403, code="FORBIDDEN")


class NotFoundError(APIError):
    def __init__(self, message: str = "Requested resource was not found"):
        super().__init__(message=message, status_code=404, code="NOT_FOUND")


class ConflictError(APIError):
    def __init__(self, message: str = "Resource already exists", details: dict | list | None = None):
        super().__init__(message=message, status_code=409, code="CONFLICT", details=details)


class RateLimitError(APIError):
    def __init__(
        self,
        message: str = "Too many attempts. Please wait before trying again.",
        retry_after: int = 900,
    ):
        super().__init__(
            message=message,
            status_code=429,
            code="RATE_LIMITED",
            details={"retry_after_seconds": retry_after},
        )
        self.retry_after = retry_after


class DatabaseError(APIError):
    def __init__(self, message: str = "Database operation failed", details: dict | None = None):
        super().__init__(message=message, status_code=503, code="DATABASE_ERROR", details=details)


def register_error_handlers(app):
    """Attach centralized JSON error handlers to the Flask application."""

    @app.errorhandler(APIError)
    def handle_api_error(err: APIError):
        response, status_code = error_response(
            message=err.message,
            code=err.code,
            status_code=err.status_code,
            details=err.details,
        )
        if isinstance(err, RateLimitError):
            response.headers["Retry-After"] = str(err.retry_after)
        return response, status_code

    @app.errorhandler(HTTPException)
    def handle_http_exception(err: HTTPException):
        code_map = {
            400: "BAD_REQUEST",
            401: "UNAUTHORIZED",
            403: "FORBIDDEN",
            404: "NOT_FOUND",
            405: "METHOD_NOT_ALLOWED",
            413: "PAYLOAD_TOO_LARGE",
            415: "UNSUPPORTED_MEDIA_TYPE",
            429: "RATE_LIMITED",
        }
        return error_response(
            message=err.description or err.name,
            code=code_map.get(err.code, "HTTP_ERROR"),
            status_code=err.code or 500,
        )

    @app.errorhandler(Exception)
    def handle_unexpected_error(err: Exception):
        current_app.logger.exception("Unhandled server exception: %s", err)
        details = {"exception": str(err)} if current_app.config.get("DEBUG") else None
        return error_response(
            message="An unexpected internal server error occurred.",
            code="INTERNAL_SERVER_ERROR",
            status_code=500,
            details=details,
        )
