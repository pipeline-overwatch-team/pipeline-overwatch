"""Satellite acquisition stage."""

import logging
from typing import Any

logger = logging.getLogger(__name__)


def acquire(data: dict[str, Any]) -> dict[str, Any]:
    # TODO: fetch Sentinel-1 / Sentinel-2 scenes covering the pipeline corridor for the requested dates.
    logger.info("stage: Satellite acquisition")
    return data
