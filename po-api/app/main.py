"""po-api: receives requests from po-frontend and dispatches tasks to the workers."""

from contextlib import asynccontextmanager
from typing import Any

from fastapi import Body, FastAPI, status
from pydantic import BaseModel

from app import celery_client
from app.db import init_db
from app.pins import router as pins_router


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="po-api", lifespan=lifespan)
app.include_router(pins_router)


class TaskSubmitted(BaseModel):
    task_id: str


class TaskStatus(BaseModel):
    task_id: str
    state: str
    result: Any = None


# Endpoints that talk to RabbitMQ or Redis are plain `def`, not `async def`:
# the Celery client blocks, so FastAPI runs them in its thread pool.


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/tasks/calculation", status_code=status.HTTP_202_ACCEPTED)
def submit_calculation(payload: dict[str, Any] = Body(default_factory=dict)) -> TaskSubmitted:
    task_id = celery_client.send(
        celery_client.CALCULATION_TASK, celery_client.CALCULATION_QUEUE, payload
    )
    return TaskSubmitted(task_id=task_id)


@app.post("/tasks/gis-ingestion", status_code=status.HTTP_202_ACCEPTED)
def submit_gis_ingestion(payload: dict[str, Any] = Body(default_factory=dict)) -> TaskSubmitted:
    task_id = celery_client.send(
        celery_client.GIS_INGESTION_TASK, celery_client.GIS_INGESTION_QUEUE, payload
    )
    return TaskSubmitted(task_id=task_id)


@app.get("/tasks/{task_id}")
def get_task(task_id: str) -> TaskStatus:
    return TaskStatus(**celery_client.get_status(task_id))
