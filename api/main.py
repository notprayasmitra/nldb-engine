from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from api.routes.generate import router as generate_router
from api.routes.execute import router as execute_router




import os

_origins = ["http://localhost:5173", "http://127.0.0.1:5173"] + [
    o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()
]

app=FastAPI(title="NLP DB Agent-V1")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)






@app.get("/health")
def health():
    return {"status": "ok"}


app.include_router(generate_router)
app.include_router(execute_router)