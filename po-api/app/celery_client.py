"""Celery app used by po-api as a producer only.

po-api never runs tasks itself and never imports worker code. It publishes
tasks to RabbitMQ by name and reads their status back from Redis.
"""

import os
from typing import Any

from celery import Celery
from celery.result import AsyncResult

# Task names and queues. These must match the names the workers register.
CALCULATION_TASK = "calculation.run"
CALCULATION_QUEUE = "calculation"
GIS_INGESTION_TASK = "gis_ingestion.run"
GIS_INGESTION_QUEUE = "gis_ingestion"


def _broker_url() -> str:
    # No default: the URL contains the RabbitMQ password.
    url = os.environ.get("CELERY_BROKER_URL")
    if not url:
        raise RuntimeError(
            "CELERY_BROKER_URL is not set (e.g. amqp://<user>:<password>@localhost:5672//)"
        )
    return url


celery_app = Celery(
    "po-api",
    broker=_broker_url(),
    backend=os.environ.get("CELERY_RESULT_BACKEND", "redis://localhost:6379/0"),
)
celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    result_expires=60 * 60 * 24,  # keep task results in Redis for 24 h
)


def send(task_name: str, queue: str, payload: dict[str, Any]) -> str:
    """Publish a task to its queue and return the task ID."""
    result = celery_app.send_task(task_name, kwargs=payload, queue=queue)
    return result.id


def get_status(task_id: str) -> dict[str, Any]:
    """Read a task's state and result from the result backend.

    Celery reports unknown task IDs as PENDING, the same as tasks still
    waiting in the queue.
    """
    result = AsyncResult(task_id, app=celery_app)
    state = result.state
    if state == "SUCCESS":
        value = result.result
    elif state == "FAILURE":
        value = {"error": repr(result.result)}
    else:
        value = None
    return {"task_id": task_id, "state": state, "result": value}
