"""Vercel entrypoint. Exposes the FastAPI app under /api (and at / as a fallback)."""
from fastapi import FastAPI

from api.main import app as core_app

app = FastAPI()
app.mount("/api", core_app)
app.mount("/", core_app)
