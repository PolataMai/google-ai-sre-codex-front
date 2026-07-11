from __future__ import annotations

from collections import defaultdict, deque
from collections.abc import Sequence

from rca_agent.analysis.logs import LogCluster
from rca_agent.domain.models import Evidence, EvidenceLink, GraphEdge, GraphNode


class DirectedGraph:
    def __init__(
        self,
        nodes: Sequence[GraphNode] = (),
        edges: Sequence[GraphEdge] = (),
    ) -> None:
        self._nodes: dict[str, GraphNode] = {}
        self._adjacency: dict[str, list[GraphEdge]] = defaultdict(list)
        for node in nodes:
            self.add_node(node)
        for edge in edges:
            self.add_edge(edge)

    @property
    def nodes(self) -> tuple[GraphNode, ...]:
        return tuple(self._nodes.values())

    def add_node(self, node: GraphNode) -> None:
        self._nodes[node.id] = node.model_copy(deep=True)

    def add_edge(self, edge: GraphEdge) -> None:
        if edge.source_id not in self._nodes or edge.target_id not in self._nodes:
            raise ValueError("graph edge references an unknown node")
        self._adjacency[edge.source_id].append(edge.model_copy(deep=True))

    def shortest_path(
        self,
        start: str,
        target: str,
        max_depth: int = 6,
    ) -> list[str] | None:
        if start not in self._nodes or target not in self._nodes:
            return None
        if start == target:
            return [start]
        queue: deque[list[str]] = deque([[start]])
        visited = {start}
        while queue:
            path = queue.popleft()
            edge_depth = len(path) - 1
            if edge_depth >= max_depth:
                continue
            for edge in self._adjacency.get(path[-1], []):
                if edge.target_id in visited:
                    continue
                next_path = [*path, edge.target_id]
                if edge.target_id == target:
                    return next_path
                visited.add(edge.target_id)
                queue.append(next_path)
        return None

    def find_node(self, kind: str, label: str) -> GraphNode | None:
        return next(
            (
                node.model_copy(deep=True)
                for node in self._nodes.values()
                if node.kind == kind and node.label == label
            ),
            None,
        )

    def find_method(self, class_name: str | None, method_name: str | None) -> GraphNode | None:
        if not method_name:
            return None
        simple_class = (class_name or "").rsplit(".", maxsplit=1)[-1]
        expected = f"{simple_class}.{method_name}" if simple_class else method_name
        return next(
            (
                node.model_copy(deep=True)
                for node in self._nodes.values()
                if node.kind == "Method"
                and (node.label == expected or node.label.endswith(f".{method_name}"))
            ),
            None,
        )

    def find_span_method(self, span_name: str) -> GraphNode | None:
        canonical_span = _canonical(span_name)
        return next(
            (
                node.model_copy(deep=True)
                for node in self._nodes.values()
                if node.kind == "Method" and _canonical(node.label) == canonical_span
            ),
            None,
        )


def correlate_evidence(
    evidence: Sequence[Evidence],
    graph: DirectedGraph,
    log_clusters: Sequence[LogCluster],
) -> list[EvidenceLink]:
    links: list[EvidenceLink] = []
    seen: set[tuple[str, str, str]] = set()

    def link(source_id: str, target_id: str, relationship: str, **attributes: object) -> None:
        key = (source_id, relationship, target_id)
        if key in seen:
            return
        seen.add(key)
        links.append(
            EvidenceLink(
                source_id=source_id,
                target_id=target_id,
                relationship=relationship,
                attributes=dict(attributes),
            )
        )

    by_id = {item.id: item for item in evidence}
    config_changes: dict[str, list[Evidence]] = defaultdict(list)

    for cluster in log_clusters:
        parsed = cluster.parsed_stack
        if parsed:
            method = graph.find_method(parsed.business_class, parsed.business_method)
            if method:
                for evidence_id in cluster.evidence_ids:
                    link(evidence_id, method.id, "THROWN_BY", fingerprint=cluster.fingerprint)
        for evidence_id in cluster.evidence_ids:
            item = by_id.get(evidence_id)
            config_key = item.attributes.get("config_key") if item else None
            if isinstance(config_key, str):
                node = graph.find_node("ConfigKey", config_key)
                if node:
                    link(evidence_id, node.id, "READS_CONFIG")

    for item in evidence:
        if item.kind == "change" and item.attributes.get("change_type") == "config":
            config_key = item.attributes.get("config_key")
            if isinstance(config_key, str):
                node = graph.find_node("ConfigKey", config_key)
                if node:
                    config_changes[config_key].append(item)
                    link(item.id, node.id, "CHANGED")
        elif item.kind == "trace":
            span_name = item.attributes.get("first_error_span")
            if isinstance(span_name, str):
                method = graph.find_span_method(span_name)
                if method:
                    link(item.id, method.id, "AFFECTS")

    for item in evidence:
        config_key = item.attributes.get("config_key")
        if item.kind == "verification" and isinstance(config_key, str):
            for change in config_changes.get(config_key, []):
                link(item.id, change.id, "VALIDATES", outcome=item.attributes.get("outcome"))
        if item.kind == "log" and isinstance(config_key, str):
            for change in config_changes.get(config_key, []):
                if change.occurred_at <= item.occurred_at:
                    link(change.id, item.id, "PRECEDES")

    return links


def _canonical(value: str) -> str:
    return "".join(character for character in value.lower() if character.isalnum())
