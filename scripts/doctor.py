#!/usr/bin/env python3
"""Print the detected engine paths and versions for troubleshooting."""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from api.caps import get_caps  # noqa: E402
from api.config import DATA_DIR, VERSION  # noqa: E402


def main() -> None:
    caps = get_caps()
    print(f"Dok-uments {VERSION} - doctor")
    print(f"python      {sys.version.split()[0]}")
    print(f"data dir    {DATA_DIR} ({'writable' if _writable(DATA_DIR) else 'NOT writable'})")
    for name in ("poppler", "magick", "chrome", "tesseract", "mutool"):
        item = caps[name]
        status = "ok" if item.get("available") else "missing"
        detail = item.get("version") or item.get("path") or ""
        print(f"{name:<11} {status:<8} {detail}")
    print(f"pillow      {caps['sharp']['version']}")
    print(f"platform    {caps['platform']}")
    if "--json" in sys.argv:
        print(json.dumps(caps, ensure_ascii=False, indent=2))


def _writable(path: Path) -> bool:
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ".doctor"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return True
    except OSError:
        return False


if __name__ == "__main__":
    main()
