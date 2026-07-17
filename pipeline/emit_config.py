"""
emit_config.py — config.yaml  ->  app/public/config.json

The browser cleaner and the Python cleaner must obey the *same* rules. Two
copies of "what counts as an opening-hours chip in German" would drift apart
within a week, and the drift would be invisible until a card showed an address
where its hours belong. So config.yaml stays the single source, and this
projects it into something the browser can fetch.

Run by build.py automatically; also runnable on its own for the upload-only flow.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent


def emit(config_path: Path | None = None, out_path: Path | None = None) -> Path:
    config_path = config_path or (ROOT / "config.yaml")
    out_path = out_path or (ROOT / "app" / "public" / "config.json")

    cfg = yaml.safe_load(config_path.read_text(encoding="utf-8")) or {}

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    return out_path


if __name__ == "__main__":
    p = emit()
    print(f"  config.yaml  ->  {p.relative_to(ROOT)}")
    sys.exit(0)
