"""GIS pipeline data parsing stage."""

import logging
from typing import Any

logger = logging.getLogger(__name__)


def parse(data: dict[str, Any]) -> dict[str, Any]:
    # TODO: convert the validated geometries into pipeline positional data and write pipeline rows to SQLite.
    logger.info("stage: GIS pipeline data parsing")
    return data
