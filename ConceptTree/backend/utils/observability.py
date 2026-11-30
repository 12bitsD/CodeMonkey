from __future__ import annotations

from collections import Counter, defaultdict, deque
from datetime import datetime, timezone
from threading import Lock
from typing import Any

_LOCK = Lock()
_REQUEST_TRACES = deque(maxlen=500)
_DB_ERROR_COUNTS: Counter[str] = Counter()
_REQUEST_METRICS: dict[str, dict[str, Any]] = defaultdict(
    lambda: {
        "count": 0,
        "errorCount": 0,
        "totalLatencyMs": 0.0,
        "maxLatencyMs": 0.0,
    }
)


def record_db_error(code: str) -> None:
    with _LOCK:
        _DB_ERROR_COUNTS[code] += 1


def record_request(
    method: str,
    route: str,
    status_code: int,
    duration_ms: float,
    request_id: str = "",
    path: str = "",
    actorId: str | None = None,
    actorEmail: str | None = None,
    event: str = "",
    context: dict[str, Any] | None = None,
) -> None:
    key = f"{method.upper()} {route}"
    with _LOCK:
        item = _REQUEST_METRICS[key]
        item["count"] += 1
        if status_code >= 500:
            item["errorCount"] += 1
        item["totalLatencyMs"] += duration_ms
        item["maxLatencyMs"] = max(item["maxLatencyMs"], duration_ms)
        _REQUEST_TRACES.append({
            "requestId": request_id or key,
            "method": method.upper(),
            "path": path or route,
            "statusCode": status_code,
            "durationMs": round(duration_ms, 2),
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "actorId": actorId,
            "actorEmail": actorEmail,
            "event": event or key,
            "context": context or {},
        })


def get_metrics_snapshot() -> dict[str, Any]:
    with _LOCK:
        request_metrics = {}
        for key, item in _REQUEST_METRICS.items():
            count = item["count"]
            avg_latency_ms = item["totalLatencyMs"] / count if count else 0.0
            request_metrics[key] = {
                "count": count,
                "errorCount": item["errorCount"],
                "avgLatencyMs": round(avg_latency_ms, 2),
                "maxLatencyMs": round(item["maxLatencyMs"], 2),
            }
        return {
            "dbErrorCounts": dict(_DB_ERROR_COUNTS),
            "requests": request_metrics,
        }


def get_request_traces(
    limit: int = 100,
    method: str | None = None,
    status: str | None = None,
    query: str = "",
) -> list[dict[str, Any]]:
    with _LOCK:
        traces = list(reversed(_REQUEST_TRACES))
    if method:
        traces = [trace for trace in traces if trace["method"] == method.upper()]
    if status == "error":
        traces = [trace for trace in traces if trace["statusCode"] >= 500]
    elif status and status.isdigit():
        traces = [trace for trace in traces if trace["statusCode"] == int(status)]
    if query.strip():
        needle = query.strip().lower()
        traces = [
            trace for trace in traces
            if (
                needle in trace["path"].lower()
                or needle in trace["requestId"].lower()
                or needle in (trace.get("actorId") or "").lower()
                or needle in (trace.get("actorEmail") or "").lower()
                or needle in trace.get("event", "").lower()
                or needle in str(trace.get("context", {})).lower()
            )
        ]
    return traces[:limit]


def reset_observability_for_tests() -> None:
    with _LOCK:
        _DB_ERROR_COUNTS.clear()
        _REQUEST_METRICS.clear()
        _REQUEST_TRACES.clear()
