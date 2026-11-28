"""Docker health check: is this container's Celery worker answering pings?

Run with `python -m app.healthcheck`. Exits 0 if the worker replied, 1 if not.

Used instead of `celery inspect ping`, which exits without closing its
RabbitMQ connection, so RabbitMQ logs "client unexpectedly closed TCP
connection" on every check.

Two things are needed to close everything properly:
- The connection that receives the reply is opened in a `with` block.
- Celery's connection pool is turned off. `control.ping` always sends the
  ping through a pooled connection, which stays open until the process
  exits; with the pool off it is closed right after use. This only affects
  this short-lived process, not the running worker.
"""

import socket
import sys

from app.worker import app

TIMEOUT_SECONDS = 5.0


def main() -> int:
    # In Docker the worker runs under Celery's default name, celery@<hostname>.
    node = f"celery@{socket.gethostname()}"
    app.conf.broker_pool_limit = 0  # see module docstring
    try:
        with app.connection_for_write() as conn:
            replies = app.control.ping(destination=[node], timeout=TIMEOUT_SECONDS, connection=conn)
    except Exception as exc:  # broker unreachable, auth failure, ...
        print(f"unhealthy: {exc}", file=sys.stderr)
        return 1
    if not replies:
        print(f"unhealthy: no reply from {node}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
