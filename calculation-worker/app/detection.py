"""Detection stage."""

import logging
from typing import Any

logger = logging.getLogger(__name__)


def detect(data: dict[str, Any]) -> dict[str, Any]:
    # TODO: detect changes and objects (construction, excavation, vegetation loss) in the acquired imagery.
    logger.info("stage: Detection")
    return data
