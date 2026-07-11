from fastapi.testclient import TestClient

from rca_agent.api.app import create_app


def test_wallet_incident_has_a_closed_evidence_chain() -> None:
    with TestClient(create_app()) as client:
        created = client.post(
            "/api/v1/investigations",
            json={"scenario_id": "wallet-nacos-timeout"},
        ).json()
        report = client.get(f"/api/v1/investigations/{created['id']}/report").json()

    assert report["status"] == "confirmed"
    assert report["confidence"] >= 85
    assert report["code_location"] == ("ConfigLoader.loadChannelConfig(ConfigLoader.java:126)")
    assert report["configuration_key"] == "wallet.channel.routing"
    assert {item["kind"] for item in report["key_evidence"]} >= {
        "metric",
        "log",
        "trace",
        "code",
        "change",
        "verification",
    }
    assert all(item["reference"] for item in report["key_evidence"])
    assert report["causal_chain"][0] == "Nacos configuration changed"
    assert report["causal_chain"][-1] == "wallet redeem requests returned HTTP 500"
    assert report["impact"]["failed_requests"] == 24_312
    assert report["impact"]["duration_minutes"] == 11
    assert report["audit"]["read_only"] is True
    assert any(
        candidate["category"] == "database" and candidate["status"] == "ruled_out"
        for candidate in report["candidates"]
    )
