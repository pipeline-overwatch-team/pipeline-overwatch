"""Post-processing stage."""

import logging
from typing import Any

logger = logging.getLogger(__name__)


def postprocess(data: dict[str, Any]) -> dict[str, Any]:
    # TODO: score and tier the obstructions, then write obstruction and obstruction issue rows to SQLite.
    logger.info("stage: Post-processing")
    return data
