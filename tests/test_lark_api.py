import asyncio
import json

import httpx
import pytest

from switchboard.blocks.lark.api import AUTH, MESSAGES, LarkAPI, LarkError


@pytest.mark.asyncio
async def test_tenant_token_cache_uses_domain_credentials_and_expiry_margin():
    now = [10.0]
    request_tokens = []
    requests = []

    def handler(request):
        assert request.url.host == "open.feishu.cn"
        if request.url.path == AUTH:
            assert request.method == "POST"
            requests.append(json.loads(request.content))
            return httpx.Response(200, json={"code": 0, "tenant_access_token": f"test-{len(requests)}", "expire": 3600})
        request_tokens.append(request.headers["authorization"])
        return httpx.Response(200, json={"code": 0})

    api = LarkAPI("feishu", httpx.MockTransport(handler), lambda: now[0])
    try:
        await asyncio.gather(*(api.call("cli_test", "fake-app-secret", "GET", MESSAGES) for _ in range(3)))
        now[0] += 3299
        await api.call("cli_test", "fake-app-secret", "GET", MESSAGES)
        assert len(requests) == 1
        now[0] += 1
        await api.call("cli_test", "fake-app-secret", "GET", MESSAGES)
        await api.call("cli_test", "fake-rotated-secret", "GET", MESSAGES)
    finally:
        await api.aclose()
    assert request_tokens == ["Bearer test-1"] * 4 + ["Bearer test-2", "Bearer test-3"]
    assert requests == [
        {"app_id": "cli_test", "app_secret": secret}
        for secret in ["fake-app-secret", "fake-app-secret", "fake-rotated-secret"]
    ]


@pytest.mark.asyncio
async def test_lark_api_backs_off_for_http_or_provider_rate_limits(monkeypatch):
    delays = []
    responses = iter([
        httpx.Response(429, headers={"x-ogw-ratelimit-reset": "3"}),
        httpx.Response(400, json={"code": 99991400}),
        httpx.Response(200, json={"code": 0, "data": {"message_id": "om_success"}}),
    ])

    async def wait(delay):
        delays.append(delay)

    def handler(request):
        assert request.url.host == "open.larksuite.com"
        if request.url.path == AUTH:
            return httpx.Response(200, json={"code": 0, "tenant_access_token": "fake-token", "expire": 7200})
        return next(responses)

    monkeypatch.setattr(asyncio, "sleep", wait)
    api = LarkAPI("lark", httpx.MockTransport(handler))
    try:
        result = await api.call("cli_test", "fake-app-secret", "POST", MESSAGES)
    finally:
        await api.aclose()
    assert delays == [3, 2]
    assert result["data"]["message_id"] == "om_success"


@pytest.mark.asyncio
async def test_lark_api_retries_a_rejected_token_and_redacts_provider_errors():
    seen = []

    def handler(request):
        if request.url.path == AUTH:
            return httpx.Response(200, json={"code": 0, "tenant_access_token": f"fake-token-{len(seen)}", "expire": 7200})
        seen.append(request.headers["authorization"])
        status, code = (401, 99991663) if len(seen) == 1 else (403, 230027)
        return httpx.Response(status, json={"code": code, "msg": "fake-token fake-app-secret"})

    api = LarkAPI("lark", httpx.MockTransport(handler))
    try:
        with pytest.raises(LarkError) as exc:
            await api.call("cli_test", "fake-app-secret", "POST", MESSAGES)
    finally:
        await api.aclose()
    assert seen == ["Bearer fake-token-0", "Bearer fake-token-1"]
    assert str(exc.value) == "Feishu / Lark: API error 230027"
