from __future__ import annotations

import ipaddress
import os
import re
import shutil
import socket
import subprocess
import tempfile
import time
import uuid
from pathlib import Path
from urllib.parse import urlparse

from .caps import get_caps
from .config import TMP_DIR
from .errors import bad_request, unprocessable

PAPER_MM = {
    "a3": (297.0, 420.0),
    "a4": (210.0, 297.0),
    "a5": (148.0, 210.0),
    "letter": (215.9, 279.4),
    "legal": (215.9, 355.6),
}


def paper_mm(size: str = "a4", orientation: str = "portrait") -> tuple[float, float]:
    width, height = PAPER_MM.get(size, PAPER_MM["a4"])
    return (height, width) if orientation == "landscape" else (width, height)


def print_css(
    *,
    page_size: str = "a4",
    orientation: str = "portrait",
    margin_mm: float = 0.0,
    print_background: bool = True,
) -> str:
    width, height = paper_mm(page_size, orientation)
    margin = max(0.0, min(50.0, margin_mm))
    mode = "exact" if print_background else "economy"
    return f"""
@page {{ size: {width}mm {height}mm; margin: {margin}mm; }}
html {{ -webkit-print-color-adjust: {mode}; print-color-adjust: {mode}; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; padding: 0; }}
img, svg {{ max-width: 100%; }}
"""


def wrap_document(body: str, head: str = "") -> str:
    return (
        '<!doctype html><html lang="fr"><head><meta charset="utf-8" />'
        '<meta name="viewport" content="width=device-width, initial-scale=1" />'
        f"{head}</head><body>{body}</body></html>"
    )


def _chrome() -> str:
    caps = get_caps()
    path = caps["chrome"].get("path")
    if not path:
        raise unprocessable(
            "Aucun navigateur compatible n'a été trouvé pour imprimer en PDF. "
            + (caps["chrome"].get("hint") or ""),
            "chrome_missing",
        )
    return path


def _chrome_args(target: str, profile: str, source: str, budget_ms: int) -> list[str]:
    args = [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--hide-scrollbars",
        "--mute-audio",
        "--no-pdf-header-footer",
        f"--print-to-pdf={target}",
        f"--user-data-dir={profile}",
        f"--virtual-time-budget={budget_ms}",
    ]
    if os.name != "nt":
        args += ["--disable-dev-shm-usage"]
    no_sandbox = os.environ.get("DOKUMENTS_CHROME_NO_SANDBOX") == "1"
    if not no_sandbox and hasattr(os, "geteuid"):
        no_sandbox = os.geteuid() == 0
    if no_sandbox:
        args += ["--no-sandbox", "--disable-setuid-sandbox"]
    args.append(source)
    return args


def _wait_for_pdf(path: Path, timeout: float = 20.0) -> int:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            size = path.stat().st_size
            if size > 400:
                return size
        except OSError:
            pass
        time.sleep(0.12)
    return 0


def _print(source: str, target: str, timeout_ms: int = 45_000) -> None:
    chrome = _chrome()
    target_path = Path(target).resolve()
    target_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(tempfile.mkdtemp(prefix="dokuments-print-"))
    profile = temporary / f"profile-{uuid.uuid4().hex[:8]}"
    budget = max(2000, min(timeout_ms - 2000, 8000))
    try:
        result = subprocess.run(
            [chrome, *_chrome_args(str(target_path), str(profile), source, budget)],
            capture_output=True,
            text=True,
            timeout=max(15, timeout_ms / 1000),
            check=False,
        )
        if _wait_for_pdf(target_path) <= 0:
            detail = (result.stderr or result.stdout or "").strip().splitlines()[-2:]
            raise unprocessable(
                "L'impression PDF a échoué." + (f" {' '.join(detail)}" if detail else ""),
                "print_failed",
            )
    finally:
        shutil.rmtree(temporary, ignore_errors=True)


def html_to_pdf(
    html: str,
    target: str,
    *,
    page_size: str = "a4",
    orientation: str = "portrait",
    margin_mm: float = 18.0,
    print_background: bool = True,
    timeout_ms: int = 45_000,
) -> None:
    temporary = Path(tempfile.mkdtemp(prefix="dokuments-html-"))
    try:
        document = html if "<html" in html.lower() else wrap_document(html)
        source = temporary / "document.html"
        source.write_text(document, encoding="utf-8")
        _print(source.as_uri(), target, timeout_ms)
    finally:
        shutil.rmtree(temporary, ignore_errors=True)


def _private_address(address: str) -> bool:
    try:
        parsed = ipaddress.ip_address(address)
    except ValueError:
        return False
    return parsed.is_private or parsed.is_loopback or parsed.is_link_local or parsed.is_reserved


def assert_public_url(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise bad_request("Cette adresse web n'est pas valide.", "invalid_url")
    if os.environ.get("DOKUMENTS_ALLOW_PRIVATE_URLS") == "1":
        return url
    host = parsed.hostname.lower()
    if host in {"localhost", "localhost.localdomain", "::1", "0.0.0.0"}:
        raise bad_request(
            "Les adresses locales ne sont pas autorisées. Ajoutez DOKUMENTS_ALLOW_PRIVATE_URLS=1 pour les activer.",
            "private_url_blocked",
        )
    try:
        addresses = socket.getaddrinfo(host, None)
    except OSError:
        addresses = []
    for item in addresses:
        if _private_address(str(item[4][0])):
            raise bad_request("Cette adresse pointe vers le réseau local et n'est pas autorisée.", "private_url_blocked")
    return url


def url_to_pdf(url: str, target: str, **kwargs: object) -> None:
    _print(assert_public_url(url), target, timeout_ms=int(kwargs.get("timeout_ms", 60_000)))  # type: ignore[arg-type]
