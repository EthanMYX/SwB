"""Every MCP client registers and reaches the owner's approval step (ZHZ-129).

Each row uses the client's published registration metadata, or the closest published example.
"""

from __future__ import annotations

import pytest

from conftest import consent

GROK_BOT = ["cursor://anysphere.cursor-mcp/oauth/callback", "https://www.cursor.com/agents/mcp/oauth/callback",
            "http://localhost:8787/callback"]
DCR = {
    "claude-web": ({"client_name": "Claude", "redirect_uris": ["https://claude.ai/api/mcp/auth_callback"],
                    "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"],
                    "token_endpoint_auth_method": "none"}, "https://claude.ai/api/mcp/auth_callback"),
    "claude-desktop": ({"client_name": "Claude", "redirect_uris": ["https://claude.com/api/mcp/auth_callback"],
                        "token_endpoint_auth_method": "client_secret_post"}, "https://claude.com/api/mcp/auth_callback"),
    "chatgpt": ({"client_name": "ChatGPT", "redirect_uris": ["https://chatgpt.com/connector_platform_oauth_redirect"],
                 "grant_types": ["authorization_code", "refresh_token"], "token_endpoint_auth_method": "client_secret_post",
                 "scope": "switchboard"}, "https://chatgpt.com/connector_platform_oauth_redirect"),
    "grok": ({"client_name": "Grok", "redirect_uris": ["https://grok.com/connectors/oauth/callback"]},
             "https://grok.com/connectors/oauth/callback"),
    "grok-bot": ({"client_name": "Grok Bot", "redirect_uris": GROK_BOT, "grant_types": ["authorization_code", "refresh_token"],
                  "response_types": ["code"], "token_endpoint_auth_method": "none"}, "http://localhost:8787/callback"),
    "grok-bot-cloud": ({"client_name": "Grok Bot", "redirect_uris": GROK_BOT}, "https://www.cursor.com/agents/mcp/oauth/callback"),
    "muse": ({"client_name": "Muse", "redirect_uris": ["https://agent.meta.ai/api/hatch/oauth/callback"]},
             "https://agent.meta.ai/api/hatch/oauth/callback"),
    "cursor": ({"client_name": "Cursor", "redirect_uris": GROK_BOT}, "cursor://anysphere.cursor-mcp/oauth/callback"),
    "vscode": ({"client_name": "Visual Studio Code", "redirect_uris": ["http://127.0.0.1:33418", "https://vscode.dev/redirect"],
                "grant_types": ["authorization_code", "refresh_token"], "token_endpoint_auth_method": "none"},
               "https://vscode.dev/redirect"),
    "antigravity-cli": ({"client_name": "Gemini CLI MCP Client", "redirect_uris": ["http://localhost:7777/oauth/callback"],
                         "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"],
                         "token_endpoint_auth_method": "none", "scope": "openid offline_access"},
                        "http://localhost:7777/oauth/callback"),
    "capy": ({"client_name": "Capy", "redirect_uris": ["https://capy.ai/api/mcp/oauth/callback"]},
             "https://capy.ai/api/mcp/oauth/callback"),
    "windsurf": ({"client_name": "Windsurf", "redirect_uris": ["windsurf://codeium.windsurf/mcp/oauth/callback",
                                                              "http://127.0.0.1:52341/callback"]},
                 "windsurf://codeium.windsurf/mcp/oauth/callback"),
    "unusual-metadata": ({"redirect_uris": ["com.example.agent:/oauth2redirect"], "grant_types": ["authorization_code", "client_credentials"],
                          "token_endpoint_auth_method": "private_key_jwt", "scope": "openid profile"},
                         "com.example.agent:/oauth2redirect"),
}
CIMD = {
    "claude-code": ("https://claude.ai/oauth/claude-code-client-metadata", "http://localhost:51234/callback"),
    "codex": ("https://chatgpt.com/oauth/codex/client.json", "http://localhost:1455/auth/callback"),
    "generic-cimd": ("https://agent.example.org/oauth/client-metadata.json", "https://agent.example.org/oauth/callback"),
}


@pytest.mark.parametrize("app", sorted(DCR))
def test_every_dcr_client_registers_and_reaches_approval(make, app):
    _, client = make()
    body, redirect = DCR[app]
    response = client.post("/register", json=body)
    assert response.status_code == 201, response.text
    registered = response.json()
    assert redirect in registered["redirect_uris"]
    page, form = consent(client, registered["client_id"], redirect=redirect)
    assert page.status_code == 200 and form, page.text[:300]


@pytest.mark.parametrize("app", sorted(CIMD))
def test_every_cimd_client_reaches_approval(make, cimd, app):
    url, redirect = CIMD[app]
    cimd.docs[url] = {"client_id": url, "client_name": app, "redirect_uris": [redirect],
                      "grant_types": ["authorization_code", "refresh_token"], "token_endpoint_auth_method": "none"}
    _, client = make()
    page, form = consent(client, url, redirect=redirect)
    assert page.status_code == 200 and form, page.text[:300]


def test_a_client_that_skips_registration_reaches_approval(make):
    _, client = make()
    page, form = consent(client, "my-fixed-client", redirect="http://127.0.0.1:9000/callback")
    assert page.status_code == 200 and form


@pytest.mark.parametrize("redirect", ["javascript:alert(1)", "data:text/html,hi", "http://evil.example/cb",
                                      "https://ok.example/cb#frag", "file:///etc/passwd"])
def test_only_unsafe_redirects_are_refused(make, redirect):
    _, client = make()
    response = client.post("/register", json={"redirect_uris": [redirect]})
    assert response.status_code == 400 and response.json()["error"] == "invalid_redirect_uri"


def test_registration_keeps_the_safe_redirects_of_a_mixed_list(make):
    _, client = make()
    response = client.post("/register", json={"redirect_uris": ["javascript:alert(1)", "https://ok.example/cb"]})
    assert response.status_code == 201 and response.json()["redirect_uris"] == ["https://ok.example/cb"]


@pytest.mark.parametrize("url", ["https://localhost/client.json", "https://127.0.0.1/client.json",
                                 "https://10.0.0.5/client.json", "https://printer.local/client.json"])
def test_cimd_never_fetches_a_private_host(make, cimd, url):
    _, client = make()
    page, _ = consent(client, url, redirect="https://ok.example/cb")
    assert page.status_code == 400 and cimd.fetches == 0
