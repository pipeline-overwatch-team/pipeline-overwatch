"""Geospatial comparison stage."""

import logging
from typing import Any

logger = logging.getLogger(__name__)


def compare(data: dict[str, Any]) -> dict[str, Any]:
    # TODO: compare detections against the pipeline positions and protection buffers stored in SQLite.
    logger.info("stage: Geospatial comparison")
    return data
