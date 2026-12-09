import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

app = FastAPI(title="Project Management MVP")
static_dir = Path(
    os.environ.get(
        "STATIC_DIR",
        Path(__file__).parent.parent / "frontend" / "out",
    )
)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


app.mount("/", StaticFiles(directory=static_dir, html=True), name="frontend")
