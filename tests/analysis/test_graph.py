from rca_agent.adapters.scenarios import ScenarioRegistry
from rca_agent.analysis.graph import DirectedGraph, correlate_evidence
from rca_agent.analysis.logs import cluster_logs
from rca_agent.domain.models import GraphEdge, GraphNode


def test_graph_finds_config_change_on_failure_path() -> None:
    scenario = ScenarioRegistry.default().get("wallet-nacos-timeout")
    graph = DirectedGraph(scenario.graph_nodes, scenario.graph_edges)

    path = graph.shortest_path("change:nacos-151950", "api:/wallet/redeem")

    assert path == [
        "change:nacos-151950",
        "config:wallet.channel.routing",
        "method:ConfigLoader.loadChannelConfig",
        "method:ChannelRouter.selectChannel",
        "method:WalletRedeemService.redeem",
        "api:/wallet/redeem",
    ]


def test_graph_stops_at_max_depth_and_handles_cycles() -> None:
    nodes = [GraphNode(id=value, kind="Method", label=value) for value in "abcdz"]
    edges = [
        GraphEdge(source_id="a", target_id="b", relationship="CALLS"),
        GraphEdge(source_id="b", target_id="a", relationship="CALLS"),
        GraphEdge(source_id="b", target_id="c", relationship="CALLS"),
        GraphEdge(source_id="c", target_id="d", relationship="CALLS"),
        GraphEdge(source_id="d", target_id="z", relationship="CALLS"),
    ]
    graph = DirectedGraph(nodes, edges)

    assert graph.shortest_path("a", "z", max_depth=2) is None
    assert graph.shortest_path("a", "z", max_depth=4) == ["a", "b", "c", "d", "z"]


def test_correlation_links_runtime_code_change_and_verification_evidence() -> None:
    scenario = ScenarioRegistry.default().get("wallet-nacos-timeout")
    graph = DirectedGraph(scenario.graph_nodes, scenario.graph_edges)
    evidence = (
        scenario.logs + scenario.traces + scenario.changes + scenario.verifications
    )

    links = correlate_evidence(evidence, graph, cluster_logs(scenario.logs))
    triples = {(link.source_id, link.relationship, link.target_id) for link in links}

    assert (
        "log-parser-1",
        "THROWN_BY",
        "method:ConfigLoader.loadChannelConfig",
    ) in triples
    assert (
        "change-nacos-routing",
        "CHANGED",
        "config:wallet.channel.routing",
    ) in triples
    assert (
        "trace-failed",
        "AFFECTS",
        "method:ChannelRouter.selectChannel",
    ) in triples
    assert (
        "verification-rollback",
        "VALIDATES",
        "change-nacos-routing",
    ) in triples
    assert (
        "change-nacos-routing",
        "PRECEDES",
        "log-parser-1",
    ) in triples
    assert not any(link.source_id == "change-unrelated-index" for link in links)
