"""Grouped credential claims: what a provider needs, its mark, and the one-link form that saves every field together.

A provider with several credentials (a GitHub App's ID and private key, a Slack workspace's bot, user and app tokens)
gets one link instead of one per field. Every field is checked before anything is stored, key fields also take a file
(.pem, .key, .txt, .json) read in the browser into the same form field, and the page shows the provider's mark and a
link to where each credential comes from.
"""

from __future__ import annotations

import html
import math
import re
from dataclasses import dataclass
from pathlib import Path

from starlette.responses import HTMLResponse, Response

from . import pages
from .claims import FILE_KINDS, MAX_FILE_BYTES, Field, GroupFieldError
from .i18n import format_number, t
from .slack.avatar_files import BUNDLED_AVATARS, agent_avatar

MARKS = Path(__file__).parent / "marks"


@dataclass(frozen=True)
class Provider:
    key: str
    title: str
    mark: str
    light: str
    dark: str


PROVIDERS = {p.key: p for p in (
    Provider("github", "GitHub", "github", "#18181b", "#f4f4f5"),
    Provider("slack", "Slack", "slack", "#4a154b", "#e9d8ea"),
    Provider("discord", "Discord", "discord", "#5865f2", "#5865f2"),
    Provider("telegram", "Telegram", "telegram", "#229ed9", "#229ed9"),
    Provider("chatgpt", "ChatGPT", "openai", "#0d0d0d", "#f4f4f5"),
    Provider("claude", "Claude", "claude", "#d97757", "#d97757"),
    Provider("gemini", "Gemini", "gemini", "#8e75b2", "#8e75b2"),
)}

_LABEL_KEYS = {
    "App ID": ("pages.claim.appId", {"term": "ID"}),
    "Private key": ("pages.claim.privateKey", {}),
    "Webhook secret": ("pages.claim.webhookSecret", {}),
    "Webhook URL": ("pages.claim.webhookUrl", {"term": "URL"}),
    "Signing secret": ("pages.claim.signingSecret", {}),
    "Bot token": ("pages.claim.botToken", {}),
    "User token": ("pages.claim.userToken", {}),
    "App-level token": ("pages.claim.appToken", {}),
    "Git SSH private key": ("pages.claim.gitSshKey", {"product": "Git", "protocol": "SSH"}),
    "Git access token": ("pages.claim.gitToken", {"product": "Git"}),
    "GitHub App": ("pages.claim.githubApp", {"product": "GitHub"}),
}
_VALIDATION_KEYS = {
    "Check the value": ("pages.claim.checkValue", {}),
    "Request a new link": ("pages.claim.newLink", {}),
    "Link expired": ("pages.claim.linkExpired", {}),
    "Use the latest link": ("pages.claim.latestLink", {}),
    "Link already used": ("pages.claim.linkUsed", {}),
    "Use a bot token": ("pages.claim.useBotToken", {}),
    "This bot already sends messages to another program. Create a new bot for SwB in BotFather.": (
        "pages.claim.telegramReceiverConflict", {"product": "SwB", "provider": "BotFather"},
    ),
    "Try the token link again when Telegram is available.": ("pages.claim.telegramUnavailable", {"provider": "Telegram"}),
    "Use the SwB owner key": ("pages.claim.useOwnerKey", {"product": "SwB"}),
    "Use a Claude routine token": ("pages.routine.useToken", {"product": "Claude"}),
    "Paste the full private key or upload the .pem file": ("pages.claim.pasteKey", {"extension": ".pem"}),
    "Use a valid .pem file": ("pages.claim.validKey", {"extension": ".pem"}),
    "Enter a continuous webhook secret": ("pages.claim.continuousSecret", {}),
    "Use a text file up to 64 KiB": ("pages.claim.textLimit", {"size": 64, "unit": "KiB"}),
    "Use a JSON object": ("pages.claim.jsonObject", {"format": "JSON"}),
    "Enter a single-line value up to 8 KiB": ("pages.claim.singleLineLimit", {"size": 8, "unit": "KiB"}),
    "Enter a numeric ID": ("pages.claim.numericId", {"term": "ID"}),
    "Use a webhook secret with at least 16 characters": ("pages.claim.secretLength", {"count": 16}),
    "Use a webhook key with at least 16 characters": ("pages.claim.keyLength", {"count": 16}),
    "Enter a public HTTPS webhook URL": ("pages.claim.publicWebhook", {"protocol": "HTTPS", "term": "URL"}),
    "Enter an HTTPS webhook URL.": ("pages.claim.httpsWebhook", {"protocol": "HTTPS", "term": "URL"}),
    "Use an unencrypted SSH private key.": ("pages.claim.unencryptedKey", {"protocol": "SSH"}),
    "Use an HTTPS access token.": ("pages.claim.httpsToken", {"protocol": "HTTPS"}),
    "Set an HTTPS or SSH remote for the credential.": ("pages.claim.backupRemote", {"https": "HTTPS", "ssh": "SSH"}),
    "Enter a numeric App ID": ("pages.claim.numericAppId", {"term": "ID"}),
    "Use the .pem file that GitHub downloads.": ("pages.claim.githubPem", {"extension": ".pem", "product": "GitHub"}),
    "Enter capy_ followed by 43 characters": ("pages.claim.capyKey", {"prefix": "capy_", "count": 43}),
    "Enter the whsec_ secret exactly as the sender shows it": ("pages.claim.webhookPrefix", {"prefix": "whsec_"}),
    "Use a random secret with at least 32 characters and 10 distinct characters.":
        ("pages.claim.randomSecret", {"length": 32, "distinct": 10}),
    "Use a token accepted by Slack": ("pages.claim.slackToken", {"product": "Slack"}),
    "Restore the original block-secrets-key file and restart SwB.":
        ("pages.claim.restoreKeyFile", {"file": "block-secrets-key", "product": "SwB"}),
}


def claim_label(label: str) -> str:
    if label in _LABEL_KEYS:
        key, values = _LABEL_KEYS[label]
        return t(key, **values)
    for prefix, key in (
        ("Webhook secret for ", "pages.claim.webhookSecretFor"),
        ("Webhook ", "pages.claim.namedWebhook"),
        ("Slack workspace ", "pages.claim.slackWorkspace"),
    ):
        if label.startswith(prefix):
            return t(key, name=label.removeprefix(prefix), product="Slack")
    if re.fullmatch(r"(?:Discord|Telegram|WeChat) bot token", label):
        return t("pages.claim.providerBotToken", provider=label.removesuffix(" bot token"))
    return label


def validation_message(message: str) -> str:
    if message in _VALIDATION_KEYS:
        key, values = _VALIDATION_KEYS[message]
        return t(key, **{name: format_number(value) if isinstance(value, int) else value for name, value in values.items()})
    if match := re.fullmatch(r"Use a Slack token that starts with (xoxb-|xoxp-|xapp-)", message):
        return t("pages.claim.slackTokenPrefix", product="Slack", prefix=match[1])
    return message


def mark(provider: str) -> str:
    p = PROVIDERS.get(provider)
    if p is None:
        return ""
    if avatar := agent_avatar(p.key):
        body = f'<img class="persona-mark" src="/avatars/{avatar}" alt="" width="22" height="22">'
    elif (path := MARKS / f"{p.mark}.svg").is_file():
        body = path.read_text().strip().replace("<svg ", f'<svg class="mark mark-{p.key}" aria-hidden="true" ', 1)
    else:
        return ""
    return f'<span class="requester-tile" data-connector="{p.key}" aria-hidden="true">{body}</span>'


def claim_field(f: Field, *, error: GroupFieldError | None = None) -> str:
    fid = f"f-{f.name}"
    get = (f'<a class="get" href="{html.escape(f.link)}" target="_blank" rel="noreferrer">{html.escape(t("pages.claim.providerSettings"))}'
           '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h6v6m0-6-9 9m6-1v6H5V8h6"/></svg></a>') if f.link else ""
    label = html.escape(claim_label(f.label)) + (f' <span class="optional">{html.escape(t("pages.claim.optional"))}</span>' if f.optional else "")
    required = "" if f.optional else " required"
    note = ""
    if error is not None:
        required += ' aria-invalid="true"'
        if error.guidance:
            required += f' aria-describedby="{fid}-error"'
            note = f'<p id="{fid}-error" role="alert">{html.escape(validation_message(error.guidance))}</p>'
    if f.kind in FILE_KINDS:
        accept = ".pem,.key,.txt" if f.kind == "pem" else ".json,.txt"
        placeholder = "-----BEGIN PRIVATE KEY-----" if f.kind == "pem" else "{ ... }"
        loaded = html.escape(t("pages.claim.fileLoaded", filename="{filename}", count="{count}", unit="KB"))
        size_warning = html.escape(t("pages.claim.fileTooLarge", size=format_number(MAX_FILE_BYTES // 1024), unit="KB"))
        failed = html.escape(t("pages.claim.fileFailed"))
        upload = html.escape(t("pages.claim.upload", extension=".pem" if f.kind == "pem" else ".json"))
        control = (f'<textarea id="{fid}" name="{f.name}" rows="4" spellcheck="false" autocomplete="off" autocapitalize="none"'
                   f' placeholder="{placeholder}"{required}></textarea>'
                   f'<div class="upload"><label class="file"><input type="file" accept="{accept}" data-target="{fid}" data-max="{MAX_FILE_BYTES}" '
                   f'data-loaded="{loaded}" data-too-large="{size_warning}" data-failed="{failed}">'
                   '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0-5 5m5-5 5 5M5 20h14"/></svg>'
                   f'{upload}</label><span class="file-name" data-for="{fid}"></span></div>')
    else:
        kind = ' inputmode="numeric" type="text"' if f.kind == "id" else ' type="password"'
        control = f'<input id="{fid}" name="{f.name}"{kind} autocomplete="off" autocapitalize="none" spellcheck="false"{required}>'
    return f'<div class="field"><div class="field-head"><label for="{fid}">{label}</label>{get}</div>{control}{note}</div>'


def page(group: dict, csrf: str, *, owner_key: bool = False, host: str = "", now: float | None = None,
         error: GroupFieldError | None = None) -> HTMLResponse:
    fields = group["fields"]
    key = (f'<div class="field"><label for="owner-key">{html.escape(t("pages.claim.ownerKey", product="SwB"))}</label>'
           '<input id="owner-key" name="owner_key" type="password" required '
           'autocomplete="new-password" autocapitalize="none" spellcheck="false"></div>') if owner_key else ""
    expiry = (html.escape(t("pages.claim.expiry", count=format_number(max(1, math.ceil((group["expires_at"] - now) / 60)))))
              if now is not None else "")
    footer = f'<footer><span>{html.escape(host)}</span><span>{expiry}</span></footer>' if host or expiry else ""
    title = t("pages.claim.checkLabel", label=claim_label(error.field.label)) if error else t("pages.claim.credentialsTitle")
    body = f"""<form method="post" autocomplete="off">
<input type="hidden" name="csrf" value="{html.escape(csrf)}">
{key}{"".join(claim_field(f, error=error if error and error.field == f else None) for f in fields)}
<div class="actions"><button type="submit" class="button primary"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>{html.escape(t("pages.claim.save"))}</button></div>
</form>{footer}"""
    return pages.page(title, body, 400 if error else 200,
                      secondary=html.escape(t("pages.claim.forName", name=claim_label(group["title"]))),
                      mark=mark(group["provider"]), field_assets=True, csp=pages.CLAIM_CSP)


def _marks_css() -> str:
    return "\n".join(f".mark-{p.key} {{ color: light-dark({p.light}, {p.dark}); }}" for p in PROVIDERS.values())


CSS = """.mark { fill: currentColor; stroke: none; }
.field { margin-bottom: 20px; }
.field-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 4px; }
.field-head label { margin: 0; }
.optional { color: var(--muted-foreground); font-weight: 400; }
.get { display: inline-flex; align-items: center; gap: 4px; color: var(--muted-foreground); text-decoration: none; font-size: 12px; }
.get:hover { color: var(--foreground); text-decoration: underline; }
input[type="text"], textarea { display: block; width: 100%; min-height: 36px; margin: 0; padding: 8px 12px;
  border: 1px solid var(--border-strong); border-radius: var(--swb-radius-md); color: inherit; background: var(--background); font: 13px var(--swb-font-mono); }
textarea { resize: vertical; min-height: 84px; }
textarea.loaded { display: none; }
.upload { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; margin-top: 8px; }
.file { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border: 1px solid var(--border-strong); border-radius: var(--swb-radius-md); cursor: pointer; font-weight: 500; }
.file:hover { border-color: var(--muted-foreground); }
.file input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.file:focus-within { outline: 2px solid var(--ring); outline-offset: 3px; }
.file-name { color: var(--muted-foreground); font-size: 12px; }
.file-name.error { color: var(--destructive); }
.get .icon { width: 13px; height: 13px; }
@media (max-width: 560px) { input[type="text"], textarea { font-size: 16px; } }
""" + _marks_css()

JS = """document.querySelectorAll('input[type=file][data-target]').forEach(function (input) {
  input.addEventListener('change', function () {
    var area = document.getElementById(input.dataset.target);
    var note = document.querySelector('.file-name[data-for="' + input.dataset.target + '"]');
    var file = input.files && input.files[0];
    if (!file) return;
    note.classList.remove('error');
    if (file.size > Number(input.dataset.max)) {
      note.textContent = input.dataset.tooLarge; note.classList.add('error'); input.value = ''; return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      area.value = String(reader.result); area.classList.add('loaded'); input.value = '';
      var count = new Intl.NumberFormat(document.documentElement.lang).format(Math.max(1, Math.round(file.size / 1024)));
      note.textContent = input.dataset.loaded.replace(/\\{(filename|count)\\}/g,
        function (_, name) { return name === 'filename' ? file.name : count; });
    };
    reader.onerror = function () { note.textContent = input.dataset.failed; note.classList.add('error'); };
    reader.readAsText(file);
  });
});
"""


def asset(name: str) -> Response:
    if name == "claim.css":
        return Response(CSS, media_type="text/css; charset=utf-8", headers={"Cache-Control": "public, max-age=3600"})
    if name == "claim.js":
        return Response(JS, media_type="text/javascript; charset=utf-8", headers={"Cache-Control": "public, max-age=3600"})
    if name == "swb.svg":
        return Response((MARKS / "swb.svg").read_bytes(), media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})
    if p := PROVIDERS.get(name.removesuffix(".svg")):
        if avatar := agent_avatar(p.key):
            return Response((BUNDLED_AVATARS / avatar).read_bytes(), media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})
        if (path := MARKS / f"{p.mark}.svg").is_file():
            return Response(path.read_bytes(), media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})
    return Response(status_code=404)
