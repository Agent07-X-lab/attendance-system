"""Production WSGI entrypoint (use with Gunicorn on Linux or Waitress on Windows)."""

from app import app
from face_utils import start_background_warmup

start_background_warmup()

if __name__ == "__main__":
    app.run()

