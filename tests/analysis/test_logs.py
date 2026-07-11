from datetime import datetime

from rca_agent.analysis.logs import cluster_logs, normalize_message, parse_java_stack
from rca_agent.domain.models import Evidence, EvidenceKind


STACK = """java.lang.IllegalStateException: configuration refresh failed
    at com.acme.wallet.config.ChannelConfigRefresher.refresh(ChannelConfigRefresher.java:54)
Caused by: org.yaml.snakeyaml.parser.ParserException: expected <block end>, but found ':'
    at org.yaml.snakeyaml.parser.ParserImpl.parseBlockNode(ParserImpl.java:123)
    at com.acme.wallet.config.ConfigLoader.loadChannelConfig(ConfigLoader.java:126)
    at com.acme.wallet.router.ChannelRouter.reload(ChannelRouter.java:81)
"""


def test_parse_java_stack_selects_deepest_cause_and_its_business_frame() -> None:
    parsed = parse_java_stack(STACK)

    assert parsed.exception_class == "java.lang.IllegalStateException"
    assert parsed.root_exception == "org.yaml.snakeyaml.parser.ParserException"
    assert parsed.business_class == "com.acme.wallet.config.ConfigLoader"
    assert parsed.business_method == "loadChannelConfig"
    assert parsed.file == "ConfigLoader.java"
    assert parsed.line == 126


def test_normalize_message_replaces_common_dynamic_values() -> None:
    message = (
        "2026-07-11T15:20:02+08:00 traceId=abc123 user=1001 "
        "host=10.2.3.4 request=550e8400-e29b-41d4-a716-446655440000"
    )

    normalized = normalize_message(message)

    assert "abc123" not in normalized
    assert "1001" not in normalized
    assert "10.2.3.4" not in normalized
    assert "550e8400" not in normalized


def test_cluster_logs_groups_dynamic_ids_and_tracks_scope() -> None:
    clusters = cluster_logs(
        [
            _log("log-1", "trace-a1", "wallet-v2-1", "1001"),
            _log("log-2", "trace-b2", "wallet-v2-2", "2002"),
        ]
    )

    assert len(clusters) == 1
    assert clusters[0].count == 2
    assert clusters[0].instances == {"wallet-v2-1", "wallet-v2-2"}
    assert clusters[0].trace_ids == {"trace-a1", "trace-b2"}
    assert clusters[0].parsed_stack is not None
    assert clusters[0].parsed_stack.line == 126


def test_parse_unstructured_text_preserves_unknown_code_location() -> None:
    parsed = parse_java_stack("connection reset by peer")

    assert parsed.root_exception is None
    assert parsed.business_class is None
    assert parsed.line is None


def _log(evidence_id: str, trace_id: str, instance: str, user_id: str) -> Evidence:
    return Evidence(
        id=evidence_id,
        kind=EvidenceKind.LOG,
        source="demo-logs",
        occurred_at=datetime.fromisoformat("2026-07-11T15:20:02+08:00"),
        summary="configuration refresh failed",
        attributes={
            "message": f"traceId={trace_id} user={user_id}\n{STACK}",
            "instance": instance,
            "version": "wallet-v2",
            "trace_id": trace_id,
        },
    )
