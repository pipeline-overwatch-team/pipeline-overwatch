"""gis-ingestion-worker: consumes the `gis_ingestion` queue.

Runs the ingestion stages in order: validation -> parsing.
"""

import logging
import os
from pathlib import Path
from typing import Any

from celery import Celery

from app import parsing, validation

logger = logging.getLogger(__name__)

TASK_NAME = "gis_ingestion.run"  # must match po-api's GIS_INGESTION_TASK
QUEUE = "gis_ingestion"  # must match po-api's GIS_INGESTION_QUEUE

# SQLite database created by po-api. Workers only read and write rows.
DATABASE_PATH = Path(os.environ.get("DATABASE_PATH", "data/overwatch.db"))


def _broker_url() -> str:
    # No default: the URL contains the RabbitMQ password.
    url = os.environ.get("CELERY_BROKER_URL")
    if not url:
        raise RuntimeError(
            "CELERY_BROKER_URL is not set (e.g. amqp://<user>:<password>@localhost:5672//)"
        )
    return url


app = Celery(
    "gis-ingestion-worker",
    broker=_broker_url(),
    backend=os.environ.get("CELERY_RESULT_BACKEND", "redis://localhost:6379/0"),
)
app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    result_expires=60 * 60 * 24,
    task_default_queue=QUEUE,
    # Only remove a task from the queue once it has finished, take one task
    # at a time, and report STARTED.
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    task_track_started=True,
)


@app.task(name=TASK_NAME)
def run(**payload: Any) -> dict[str, Any]:
    logger.info("GIS ingestion started with payload %s", payload)
    data: dict[str, Any] = dict(payload)
    data = validation.validate(data)
    data = parsing.parse(data)
    logger.info("GIS ingestion finished")
    return {
        "status": "stub",
        "stages": ["validation", "parsing"],
        "data": data,
    }
