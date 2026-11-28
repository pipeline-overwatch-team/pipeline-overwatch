"""GIS pipeline data validation stage."""

import logging
from typing import Any

logger = logging.getLogger(__name__)


def validate(data: dict[str, Any]) -> dict[str, Any]:
    # TODO: check the uploaded GIS file (e.g. GeoJSON) is well formed, has a known CRS and contains line geometries.
    logger.info("stage: GIS pipeline data validation")
    return data
