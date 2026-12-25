"""Letting a tablet on the same network open the app, and telling it where.

The app listens on loopback only, because it has no password. Sharing it is a
switch on the start page: it adds listeners on this machine's own network
addresses to the running server, and removes them again, with no restart. It is
never remembered, so closing the app always ends it.
"""

from __future__ import annotations

import asyncio
import contextlib
import ipaddress
import json
import logging
import shutil
import socket
import subprocess
from pathlib import Path

import uvicorn

log = logging.getLogger(__name__)


#: Where a tablet reaches this machine from anywhere, not just the same Wi-Fi.
#:
#: Tailscale (and similar mesh VPNs) give the machine a stable name and a real
#: certificate, which a LAN address cannot offer: the IP changes whenever the
#: router hands out a new lease, and plain HTTP blocks installing the app to a
#: home screen. Detected rather than configured, because a name you have to
#: look up by hand is the step people give up on.
def _tailscale_binary() -> str | None:
    found = shutil.which("tailscale")
    if found:
        return found
    for candidate in (
        r"C:\Program Files\Tailscale\tailscale.exe",
        "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
        "/usr/bin/tailscale",
    ):
        if Path(candidate).exists():
            return candidate
    return None


def _run_tailscale(args: list[str]) -> dict | None:
    binary = _tailscale_binary()
    if not binary:
        return None
    try:
        out = subprocess.run(
            [binary, *args],
            capture_output=True,
            # Not the Windows code page: device names can be in any script.
            encoding="utf-8",
            errors="replace",
            timeout=5,
            # Tailscale is optional; a machine without it must not stall start-up.
            check=True,
        )
        return json.loads(out.stdout)
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError):
        return None


def tailscale_url(port: int, lan: bool) -> str | None:
    """An HTTPS URL for this app over Tailscale, or a plain name, or nothing.

    Prefers a `tailscale serve` proxy pointing at our port, because that gives
    a trusted certificate and therefore a page that can be installed offline.
    Falls back to the MagicDNS name over plain HTTP, which still works from
    anywhere and still survives the LAN address changing — but only when the
    app is shared with the network (`lan`), or the address would not open.
    """
    serve = _run_tailscale(["serve", "status", "--json"]) or {}
    targets = {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}
    for host_port, entry in (serve.get("Web") or {}).items():
        handlers = (entry or {}).get("Handlers") or {}
        for handler in handlers.values():
            if (handler or {}).get("Proxy") in targets:
                return f"https://{host_port}"

    if not lan:
        return None
    status = _run_tailscale(["status", "--json"]) or {}
    name = ((status.get("Self") or {}).get("DNSName") or "").rstrip(".")
    if name and (status.get("Self") or {}).get("Online"):
        return f"http://{name}:{port}"
    return None


_CGNAT = ipaddress.IPv4Network("100.64.0.0/10")


def _primary_ipv4() -> str | None:
    """The address on the interface that carries the default route.

    A UDP socket "connected" to a public address sends nothing; it just makes
    the OS choose the outbound interface, and its address is the one a device
    on the same network as the router can actually reach. This is how the real
    Wi-Fi/Ethernet address is told apart from a VirtualBox or VMware host-only
    adapter (192.168.56.x and the like) — those are just as "private" but route
    nowhere a tablet can follow, which is why one of the listed addresses never
    worked.
    """
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


def lan_addresses() -> list[str]:
    """This machine's own addresses on the local network, best first."""
    # The default-route address is the reachable one. Ignore it if it is a VPN
    # address (Tailscale/CGNAT) or not private — then we cannot single out a
    # real LAN interface and fall back to offering every private address.
    primary = _primary_ipv4()
    if primary:
        try:
            pip = ipaddress.IPv4Address(primary)
            if not pip.is_private or pip.is_loopback or pip in _CGNAT:
                primary = None
        except ValueError:
            primary = None

    candidates: list[str] = []
    try:
        host = socket.gethostname()
        for info in socket.getaddrinfo(host, None):
            addr = info[4][0]
            # Skip loopback (already covered) and IPv6, which browsers give as
            # a bracketed form that rarely matches what was typed.
            if ":" in addr or addr.startswith("127."):
                continue
            try:
                ip = ipaddress.IPv4Address(addr)
            except ValueError:
                continue
            # Real private addresses only. A VPN adapter's address — Tailscale's
            # 100.64/10, Radmin's 26/8 — looks plausible but a tablet on the
            # same Wi-Fi cannot reach it. Tailscale is offered separately, by
            # name, where it actually helps.
            if not ip.is_private or ip.is_link_local or ip.is_loopback or ip in _CGNAT:
                continue
            if addr not in candidates:
                candidates.append(addr)
    except OSError:
        log.warning("Could not determine LAN addresses", exc_info=True)

    if primary:
        # Keep the real interface and anything sharing its /24; drop isolated
        # virtual adapters (a host-only 192.168.56.x sits on a different /24).
        # A machine with two genuinely separate LANs is rare; that setup can
        # look the second address up by hand.
        subnet = ipaddress.ip_network(primary + "/24", strict=False)
        addrs = [primary] + [
            a for a in candidates
            if a != primary and ipaddress.IPv4Address(a) in subnet
        ]
    else:
        addrs = candidates

    return addrs


def tailscale_address() -> str | None:
    """This machine's IPv4 address on the tailnet, if it is on one."""
    status = _run_tailscale(["status", "--json"]) or {}
    me = status.get("Self") or {}
    if not me.get("Online"):
        return None
    return next((a for a in me.get("TailscaleIPs") or [] if "." in a), None)


class _Listener(uvicorn.Server):
    """A second front door to the same app, inside the same event loop."""

    @contextlib.contextmanager
    def capture_signals(self):
        # Ctrl+C belongs to the main server; taking it over would break exit.
        yield


class Sharing:
    """The listeners a tablet connects to. Used from the event loop only."""

    def __init__(self) -> None:
        self._open: dict[str, tuple[_Listener, asyncio.Task]] = {}
        self._lock = asyncio.Lock()
        self.on = False

    async def start(self, app, port: int, addresses: list[str]) -> list[str]:
        """Listen on exactly `addresses`; returns the ones that worked.

        Also called while already on, to follow the machine to a new network.
        """
        async with self._lock:
            for address in [a for a in self._open if a not in addresses]:
                await self._close(address)
            for address in addresses:
                if address not in self._open:
                    await self._listen(app, address, port)
            self.on = bool(self._open)
            return [a for a in addresses if a in self._open]

    async def stop(self) -> None:
        async with self._lock:
            self.on = False
            for address in list(self._open):
                await self._close(address)

    async def _listen(self, app, address: str, port: int) -> None:
        # Bound here rather than by uvicorn, which exits the process on failure.
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            sock.bind((address, port))
        except OSError as exc:
            sock.close()
            log.warning("Cannot listen on %s:%s: %s", address, port, exc)
            return
        server = _Listener(uvicorn.Config(
            app,
            lifespan="off",  # the main server already ran start-up
            log_config=None,
            # Nobody on the network gets to say who they are: set_key trusts
            # the caller's address.
            proxy_headers=False,
            timeout_graceful_shutdown=1,
        ))
        task = asyncio.create_task(server.serve(sockets=[sock]))
        while not server.started and not task.done():
            await asyncio.sleep(0.01)
        if task.done():
            sock.close()
            log.warning("Listener on %s:%s stopped: %s", address, port, task.exception())
            return
        self._open[address] = (server, task)
        log.info("Sharing with the network on http://%s:%s", address, port)

    async def _close(self, address: str) -> None:
        server, task = self._open.pop(address)
        server.should_exit = True
        await task
        log.info("Stopped sharing on %s", address)


sharing = Sharing()
