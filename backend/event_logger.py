import json
import os
import threading
import traceback
from dotenv import load_dotenv
from psycopg_pool import ConnectionPool
from psycopg.rows import tuple_row
load_dotenv()

from config.database_config import pool as main_pool, POSTGRES_DB_URI
from automated_sentryloop_trigger.sentryloop_trigger import maybe_trigger_investigation


DB_DSN = os.getenv("DB_URI_FOR_LOGS")
_logs_pool: ConnectionPool | None = None


def _get_logs_pool() -> ConnectionPool | None:
    global _logs_pool
    if not DB_DSN:
        return None
    if DB_DSN == POSTGRES_DB_URI:
        return main_pool
    if _logs_pool is None:
        _logs_pool = ConnectionPool(
            conninfo=DB_DSN,
            max_size=4,
            max_idle=300,
            kwargs={"autocommit": True, "row_factory": tuple_row},
            check=ConnectionPool.check_connection,
        )
    return _logs_pool


def _is_sentryloop_enabled() -> bool:
    flag = os.getenv("ENABLE_SENTRYLOOP_TRIGGER")
    if flag is not None:
        return flag.strip().lower() in {"1", "true", "yes"}
    env = (os.getenv("ENV") or os.getenv("APP_ENV") or os.getenv("RAILWAY_ENVIRONMENT") or "").strip().lower()
    return env == "production"


def log_event(service: str, event_type: str, message: str,
              severity: str = "error", node_or_route: str | None = None,
              thread_id: str | None = None, context: dict | None = None):
    logs_pool = _get_logs_pool()
    if logs_pool is None:
        print("[events_logger] DB_URI_FOR_LOGS environment variable is not set.")
        return

    try:
        with logs_pool.connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO events (service, event_type, severity, node_or_route,
                                        thread_id, message, context, source)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, 'app_shim')
                    """,
                    (
                        service,
                        event_type,
                        severity,
                        node_or_route,
                        thread_id,
                        message,
                        json.dumps(context or {}),
                    ),
                )
        if _is_sentryloop_enabled():
            def _bg_trigger():
                try:
                    with logs_pool.connection() as bg_conn:
                        maybe_trigger_investigation(bg_conn, service, severity, node_or_route, event_type, message, context)
                except Exception as ex:
                    print(f"[events_logger] background sentryloop trigger failed: {ex}")

            threading.Thread(target=_bg_trigger, daemon=True).start()
    except Exception:
        print(f"[events_logger] failed to log event: {traceback.format_exc()}")