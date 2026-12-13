"""Production WSGI entry point for Gunicorn / Waitress."""

import os
from app import create_app

application = create_app(os.getenv("FLASK_ENV", "production"))
app = application
