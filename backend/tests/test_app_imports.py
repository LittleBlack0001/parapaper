"""The whole app must import.

The Claude engine commit turned some of main.py's string quotes into
typographic ones, which is a SyntaxError — the backend could not start at all,
yet every test still passed, because none of them imported main.py. This one
does, so a file that cannot even be parsed fails the suite.
"""


def test_app_imports_and_registers_routes():
    from app.main import app

    api_routes = {r.path for r in app.routes if getattr(r, "path", "").startswith("/api")}
    assert "/api/translate" in api_routes
    assert "/api/jobs/{job_id}/blocks" in api_routes
    assert "/api/health" in api_routes
