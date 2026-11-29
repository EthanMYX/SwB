from __future__ import annotations

import base64
import binascii
import re
from datetime import datetime
from typing import TYPE_CHECKING, Any

import httpx
import jwt
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey
from cryptography.hazmat.primitives.serialization import load_pem_private_key

from ...claims import ClaimInputError, Field
from .. import BlockError

if TYPE_CHECKING:
    from ...core import Switchboard
    from .. import Block

APP_ID_ENV = "GITHUB_APP_ID"
INSTALLATION_ID_ENV = "GITHUB_INSTALLATION_ID"
PRIVATE_KEY_ENV = "GITHUB_APP_PRIVATE_KEY"
TOKEN_ENV = "GITHUB_TOKEN"
API_URL = "https://api.github.com"
ID_RE = re.compile(r"[1-9][0-9]{0,18}")
MAX_ID = (1 << 63) - 1
REPO_RE = re.compile(r"[A-Za-z0-9-]{1,100}/[A-Za-z0-9_.-]{1,100}")
INSTALLATION_URL_RE = re.compile(r"https://github\.com/(?:organizations/[A-Za-z0-9-]{1,100}/)?settings/installations/(?P<id>[0-9]+)")
PEM_RE = re.compile(r"-----BEGIN ((?:RSA )?PRIVATE KEY)-----\s*(.*?)\s*-----END \1-----", re.DOTALL)


def github_app(webhook_secret_env: str | None = None, *, webhook_secret_saved: bool = False) -> tuple[str, str, list[Field]]:
    settings = "https://github.com/settings/apps"
    fields = [Field(APP_ID_ENV, "App ID", "id", "The number at the top of the app's General settings.", link=settings),
              Field(PRIVATE_KEY_ENV, "Private key", "pem",
                    "Under Private keys, Generate a private key, then upload the .pem file it downloads.", link=settings)]
    if webhook_secret_env and not webhook_secret_saved:
        fields.append(Field(webhook_secret_env, "Webhook secret", "webhook_secret", "The secret set under Webhook, if the app sends events.",
                            optional=True, link=settings))
    return "GitHub App", "github", fields


def repo_name(value: Any) -> str | None:
    if isinstance(value, str) and REPO_RE.fullmatch(value) and value.rsplit("/", 1)[1] not in {".", ".."}:
        return value.lower()
    return None


def provider_id(value: Any) -> str | None:
    if type(value) is int or isinstance(value, str):
        value = str(value)
        if ID_RE.fullmatch(value) and int(value) <= MAX_ID:
            return value
    return None


def validate_app_id(value: str) -> None:
    if provider_id(value) is None:
        raise ClaimInputError("Enter a numeric App ID")


def load_rsa_private_key(pem: str) -> RSAPrivateKey:
    try:
        key = load_pem_private_key(pem.encode(), password=None)
        if isinstance(key, RSAPrivateKey):
            return key
    except (ValueError, TypeError, UnsupportedAlgorithm):
        pass
    raise ClaimInputError("Use the .pem file that GitHub downloads.")


def private_key(value: str) -> RSAPrivateKey:
    found = PEM_RE.fullmatch(value.strip().replace("\\n", "\n"))
    if found is None:
        found = PEM_RE.fullmatch(base64.b64decode(value, validate=True).decode().strip())
    if found is None:
        raise ValueError("invalid PEM")
    label, body = found.groups()
    body = "".join(body.split())
    pem = f"-----BEGIN {label}-----\n" + "\n".join(body[i:i + 64] for i in range(0, len(body), 64)) + f"\n-----END {label}-----\n"
    return load_rsa_private_key(pem)


class GitHubAPI:
    def __init__(self, core: Switchboard, app_id: str | None, installation_id: str | None,
                 app_id_env: str, private_key_env: str, token_env: str, *, block: Block | None = None):
        self.core = core
        self.block = block
        self.app_id = app_id
        self.installation_id = installation_id
        self.app_id_env = app_id_env
        self.private_key_env = private_key_env
        self.token_env = token_env
        self.http: httpx.AsyncClient | None = None
        self.tokens: dict[str, tuple[str, float, str, tuple[str, str, str, str]]] = {}
        self._verified_pat: tuple[str, str] | None = None
        self._pat_check: tuple[str, str] | None = None
        self._key_source: str | None = None
        self._key: RSAPrivateKey | None = None

    def credentials(self) -> tuple[str, str, str, str]:
        return (self.app_id or self.core.secret(self.app_id_env) or "",
                self.installation_id or self.core.secret(INSTALLATION_ID_ENV) or "",
                self.core.secret(self.private_key_env) or "", self.core.secret(self.token_env) or "")

    def auth_type(self) -> str | None:
        app_id, _, key, token = self.credentials()
        if provider_id(app_id) and self.app_key(key) is not None:
            return "app"
        if token:
            return "pat"
        return None

    def app_key(self, value: str) -> RSAPrivateKey | None:
        if value != self._key_source:
            self._key_source = value
            self._key = None
            if value:
                try:
                    self._key = private_key(value)
                except ValueError:
                    pass
        return self._key

    async def _response(self, method: str, path: str, token: str, *,
                        credential: tuple[str, bytes | None] | None = None, **kwargs: Any) -> httpx.Response:
        if self.http is None:
            raise BlockError("GitHub API client is not running")
        try:
            response = await self.http.request(method, path, headers={"Authorization": f"Bearer {token}"}, **kwargs)
        except (httpx.HTTPError, ValueError):
            raise BlockError("Could not reach the GitHub API") from None
        if self.block is not None and credential is not None:
            name, tag = credential
            if tag is not None:
                if response.status_code == 401:
                    if name == self.private_key_env:
                        self.core.credential_rejected(self.block, name, tag, kind="pem", label="Private key")
                    else:
                        self.core.credential_rejected(self.block, name, tag, label="GitHub token")
                elif response.is_success:
                    self.core.credential_accepted(self.block, name, tag)
        if response.status_code == 401:
            raise BlockError("GitHub did not accept the configured credentials (HTTP 401)")
        if response.status_code in {403, 404}:
            raise BlockError(f"GitHub denied access (HTTP {response.status_code}); check repository access and permissions")
        if not response.is_success:
            raise BlockError(f"GitHub rejected the request (HTTP {response.status_code})")
        return response

    @staticmethod
    def _data(response: httpx.Response, list_response: bool = False) -> dict[str, Any]:
        try:
            data = response.json()
        except ValueError:
            raise BlockError("GitHub returned an invalid API response") from None
        if list_response and isinstance(data, list):
            return {"labels": data}
        if not isinstance(data, dict):
            raise BlockError("GitHub returned an invalid API response")
        return data

    async def request(self, method: str, path: str, token: str, *, list_response: bool = False, **kwargs: Any) -> dict[str, Any]:
        return self._data(await self._response(method, path, token, **kwargs), list_response)

    async def verify_pat(self, token: str) -> list[str] | None:
        credential = self.token_env, self.core.credential_tag(self.token_env, token)
        try:
            response = await self._response("GET", "/user", token, credential=credential)
            actor = provider_id(self._data(response).get("id"))
            if actor is None:
                raise BlockError("GitHub did not return a valid token account ID")
        except BlockError as exc:
            self._pat_check = (token, str(exc))
            self._verified_pat = None
            raise
        self._pat_check = None
        self._verified_pat = token, actor
        raw = response.headers.get("X-OAuth-Scopes")
        return None if raw is None else sorted({scope.strip() for scope in raw.split(",") if scope.strip()})

    @property
    def pat_problem(self) -> str | None:
        if self._pat_check and self.auth_type() == "pat" and self._pat_check[0] == self.credentials()[3]:
            return self._pat_check[1]
        return None

    def app_jwt(self) -> str:
        app_id, installation_id, key, _ = self.credentials()
        if not provider_id(app_id) or not key or (installation_id and not provider_id(installation_id)):
            raise BlockError("Configure a valid GitHub App ID, private key, and optional installation ID")
        if (parsed_key := self.app_key(key)) is None:
            raise BlockError("The GitHub App private key is invalid")
        try:
            now = int(self.core.clock())
            return jwt.encode({"iat": now - 60, "exp": now + 540, "iss": app_id}, parsed_key, algorithm="RS256")
        except (binascii.Error, ValueError, TypeError, UnicodeError, jwt.PyJWTError):
            raise BlockError("The GitHub App private key is invalid") from None

    async def installation(self, repo: str | None, app_jwt: str, *, installation_id: str | None = None,
                           key_tag: bytes | None = None) -> tuple[str, dict[str, str], str | None]:
        _, pinned_id, _, _ = self.credentials()
        expected_id = installation_id or pinned_id
        path = f"/repos/{repo}/installation" if repo else f"/app/installations/{expected_id}"
        data = await self.request("GET", path, app_jwt, credential=(self.private_key_env, key_tag))
        ident = provider_id(data.get("id"))
        if not ident or (expected_id and ident != expected_id) or data.get("suspended_at"):
            raise BlockError("GitHub App installation is not authorized for this repository")
        raw = data.get("permissions")
        permissions = {key: value for key, value in raw.items() if value in ("read", "write")} if isinstance(raw, dict) else {}
        url = data.get("html_url")
        match = INSTALLATION_URL_RE.fullmatch(url) if isinstance(url, str) else None
        return ident, permissions, url if match and match["id"] == ident else None

    async def issue_event(self, repo: str, number: str, actor: str) -> str:
        token, verified_actor = self._verified_pat or ("", "")
        if actor != verified_actor or token != self.credentials()[3]:
            raise BlockError("The verified GitHub token changed during the write")
        issue = await self.request("GET", f"/repos/{repo}/issues/{number}", token)
        if provider_id(issue.get("number")) != number:
            raise BlockError("GitHub did not return the requested issue")
        return "pull_request" if "pull_request" in issue else "issues"

    async def write(self, repo: str, path: str, data: dict[str, Any], required: tuple[str, ...], *,
                    method: str = "POST") -> tuple[dict[str, Any], str | None]:
        credentials = self.credentials()
        auth_type = self.auth_type()
        credential = None
        actor = None
        if auth_type == "app":
            cached = self.tokens.get(repo)
            if cached and cached[1] > self.core.clock() + 60 and cached[2] in required and cached[3] == credentials:
                token = cached[0]
            else:
                app_jwt = self.app_jwt()
                key_tag = self.core.credential_tag(self.private_key_env, credentials[2])
                ident, permissions, _ = await self.installation(repo, app_jwt, key_tag=key_tag)
                permission = next((key for key in required if permissions.get(key) == "write"), None)
                if not permission:
                    raise BlockError(f"The GitHub App needs {' or '.join(key + ': write' for key in required)} for this repository")
                issued = await self.request("POST", f"/app/installations/{ident}/access_tokens", app_jwt,
                                            credential=(self.private_key_env, key_tag),
                                            json={"repositories": [repo.split("/", 1)[1]], "permissions": {permission: "write"}})
                token = issued.get("token")
                if not isinstance(token, str) or not token:
                    raise BlockError("GitHub did not return an installation access token")
                try:
                    expiration = datetime.fromisoformat(issued["expires_at"]).timestamp()
                except (KeyError, TypeError, ValueError, OverflowError):
                    expiration = 0
                self.tokens[repo] = (token, expiration, permission, credentials)
        elif auth_type == "pat":
            token = credentials[3]
            credential = self.token_env, self.core.credential_tag(self.token_env, token)
            if not self._verified_pat or self._verified_pat[0] != token:
                try:
                    await self.verify_pat(token)
                except BlockError:
                    pass
            if self._verified_pat and self._verified_pat[0] == token:
                actor = self._verified_pat[1]
        else:
            raise BlockError("Connect a GitHub App or a repository-scoped GitHub token before using GitHub writes")
        return await self.request(method, f"/repos/{repo}{path}", token, credential=credential,
                                  list_response=path.endswith("/labels"), json=data), actor
