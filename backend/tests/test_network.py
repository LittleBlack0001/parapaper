"""Sharing with a tablet: off by default, and only this machine can turn it on."""

import socket
import urllib.request

import pytest
from fastapi.testclient import TestClient

from app import main, network

LOCAL = ("127.0.0.1", 5000)
REMOTE = ("192.168.1.20", 5000)


@pytest.fixture
def port(monkeypatch, tmp_path):
    with socket.socket() as s:
        s.bind(("127.0.0.2", 0))
        free = s.getsockname()[1]
    monkeypatch.setattr(main, "IN_CONTAINER", False)
    monkeypatch.setattr(main, "STATIC_DIR", tmp_path)
    # A second loopback address stands in for the network, so the test needs none.
    monkeypatch.setattr(network, "lan_addresses", lambda: ["127.0.0.2"])
    monkeypatch.setattr(network, "_run_tailscale", lambda args: None)
    return free


def client(port, who=LOCAL):
    return TestClient(main.app, base_url=f"http://127.0.0.1:{port}", client=who)


def answers(port) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.2:{port}/api/health", timeout=3) as r:
            return r.status == 200
    except OSError:
        return False


def test_switching_on_and_off_without_a_restart(port):
    with client(port) as c:
        assert c.get("/api/network").json() == {"canShare": True, "lan": False, "urls": [], "tailscale": None}
        assert not answers(port)

        on = c.post("/api/network", json={"lan": True}).json()
        assert on["lan"] is True and on["urls"] == [f"http://127.0.0.2:{port}"]
        assert answers(port)

        assert c.post("/api/network", json={"lan": False}).json()["lan"] is False
        assert not answers(port)

        # And again: the address must have been released properly.
        assert c.post("/api/network", json={"lan": True}).status_code == 200
        assert answers(port)
    # Closing the app ends it.
    assert not answers(port)


def test_no_network_is_reported_and_leaves_the_app_running(port, monkeypatch):
    monkeypatch.setattr(network, "lan_addresses", lambda: [])
    with client(port) as c:
        assert c.post("/api/network", json={"lan": True}).status_code == 503
        assert c.get("/api/health").status_code == 200


def test_a_tablet_can_change_neither_the_switch_nor_the_key(port):
    with client(port, REMOTE) as c:
        assert c.post("/api/network", json={"lan": True}).status_code == 403
        assert c.post("/api/setup/key", json={"key": "x"}).status_code == 403


def test_tailscale_https_proxy_is_offered_without_sharing(port, monkeypatch):
    web = {"your-machine.tailnet.ts.net:8443": {"Handlers": {"/": {"Proxy": f"http://127.0.0.1:{port}"}}}}
    monkeypatch.setattr(network, "_run_tailscale", lambda args: {"Web": web} if args[0] == "serve" else None)
    with client(port) as c:
        assert c.get("/api/network").json()["tailscale"] == "https://your-machine.tailnet.ts.net:8443"


def test_the_addresses_follow_the_machine_while_sharing(port, monkeypatch):
    # Tailscale signed in, or another Wi-Fi joined, after sharing was turned on.
    with client(port) as c:
        c.post("/api/network", json={"lan": True})
        monkeypatch.setattr(network, "lan_addresses", lambda: ["127.0.0.3"])
        assert c.get("/api/network").json()["urls"] == [f"http://127.0.0.3:{port}"]
        assert not answers(port)  # the old address is closed

        status = {"Self": {"Online": True, "DNSName": "your-machine.tailnet.ts.net.", "TailscaleIPs": ["127.0.0.2"]}}
        monkeypatch.setattr(network, "_run_tailscale", lambda args: status if args[0] == "status" else None)
        assert c.get("/api/network").json()["tailscale"] == f"http://your-machine.tailnet.ts.net:{port}"
        assert answers(port)
