from __future__ import annotations

import hashlib
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime

from rca_agent.domain.models import Evidence

ISO_TIMESTAMP_RE = re.compile(
    r"\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b"
)
UUID_RE = re.compile(
    r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-"
    r"[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\b"
)
IPV4_RE = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
TRACE_RE = re.compile(r"(?i)\b(trace[_-]?id\s*[=:]\s*)[a-z0-9_-]+")
NUMBER_RE = re.compile(r"(?<![\w.])-?\d+(?:\.\d+)?(?![\w.])")
EXCEPTION_RE = re.compile(
    r"^(?P<caused>Caused by:\s*)?(?P<class>[\w.$]+(?:Exception|Error))"
    r"(?::\s*(?P<message>.*))?$"
)
FRAME_RE = re.compile(
    r"\s*at\s+(?P<class>[\w.$]+)\.(?P<method>[\w$<>]+)"
    r"\((?P<file>[^:()]+)(?::(?P<line>\d+))?\)"
)
DEFAULT_FRAMEWORK_PREFIXES = (
    "java.",
    "jdk.",
    "sun.",
    "org.springframework.",
    "org.apache.",
    "org.yaml.",
    "com.sun.",
)


@dataclass(frozen=True, slots=True)
class ParsedStack:
    exception_class: str | None = None
    exception_message: str | None = None
    root_exception: str | None = None
    root_message: str | None = None
    business_class: str | None = None
    business_method: str | None = None
    file: str | None = None
    line: int | None = None


@dataclass(slots=True)
class LogCluster:
    fingerprint: str
    normalized_message: str
    count: int
    first_seen: datetime
    last_seen: datetime
    representative: Evidence
    parsed_stack: ParsedStack | None = None
    instances: set[str] = field(default_factory=set)
    versions: set[str] = field(default_factory=set)
    trace_ids: set[str] = field(default_factory=set)
    evidence_ids: list[str] = field(default_factory=list)


def normalize_message(message: str) -> str:
    normalized = UUID_RE.sub("<uuid>", message)
    normalized = IPV4_RE.sub("<ip>", normalized)
    normalized = ISO_TIMESTAMP_RE.sub("<timestamp>", normalized)
    normalized = TRACE_RE.sub(r"\1<trace-id>", normalized)
    normalized = NUMBER_RE.sub("<number>", normalized)
    return normalized


def parse_java_stack(
    text: str,
    framework_prefixes: tuple[str, ...] = DEFAULT_FRAMEWORK_PREFIXES,
) -> ParsedStack:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    exceptions: list[tuple[int, re.Match[str]]] = []
    for index, line in enumerate(lines):
        match = EXCEPTION_RE.match(line)
        if match:
            exceptions.append((index, match))

    if not exceptions:
        return ParsedStack()

    top_index, top = next(
        ((index, match) for index, match in exceptions if not match.group("caused")),
        exceptions[0],
    )
    causes = [(index, match) for index, match in exceptions if match.group("caused")]
    root_index, root = causes[-1] if causes else (top_index, top)

    frame = None
    for line in lines[root_index + 1 :]:
        if EXCEPTION_RE.match(line):
            break
        candidate = FRAME_RE.match(line)
        if candidate and not candidate.group("class").startswith(framework_prefixes):
            frame = candidate
            break

    return ParsedStack(
        exception_class=top.group("class"),
        exception_message=top.group("message"),
        root_exception=root.group("class"),
        root_message=root.group("message"),
        business_class=frame.group("class") if frame else None,
        business_method=frame.group("method") if frame else None,
        file=frame.group("file") if frame else None,
        line=int(frame.group("line")) if frame and frame.group("line") else None,
    )


def cluster_logs(logs: Sequence[Evidence]) -> list[LogCluster]:
    clusters: dict[str, LogCluster] = {}
    for log in sorted(logs, key=lambda item: item.occurred_at):
        message = str(log.attributes.get("message", log.summary))
        normalized = normalize_message(message)
        parsed = parse_java_stack(message)
        fingerprint_input = "|".join(
            [
                parsed.exception_class or "",
                parsed.root_exception or "",
                parsed.business_class or "",
                parsed.business_method or "",
                normalized,
            ]
        )
        fingerprint = hashlib.sha256(fingerprint_input.encode()).hexdigest()[:16]
        cluster = clusters.get(fingerprint)
        if cluster is None:
            cluster = LogCluster(
                fingerprint=fingerprint,
                normalized_message=normalized,
                count=0,
                first_seen=log.occurred_at,
                last_seen=log.occurred_at,
                representative=log,
                parsed_stack=parsed if parsed.root_exception else None,
            )
            clusters[fingerprint] = cluster
        cluster.count += 1
        cluster.last_seen = max(cluster.last_seen, log.occurred_at)
        cluster.evidence_ids.append(log.id)
        _add_if_text(cluster.instances, log.attributes.get("instance"))
        _add_if_text(cluster.versions, log.attributes.get("version"))
        _add_if_text(cluster.trace_ids, log.attributes.get("trace_id"))
    return sorted(clusters.values(), key=lambda item: (-item.count, item.first_seen))


def _add_if_text(target: set[str], value: object) -> None:
    if isinstance(value, str) and value:
        target.add(value)
