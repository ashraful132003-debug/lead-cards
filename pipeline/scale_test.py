"""Proves the deck's cost does not scale with its size.

Builds a synthetic deck of N leads from the real sheet, swaps it in, and hands
off to the browser timing check. "It works on 100 rows" proves nothing about
the claim that this handles an unbounded scrape, so measure it instead.

    python pipeline/scale_test.py --n 20000
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
LEADS = ROOT / "app" / "public" / "leads"
BACKUP = ROOT / "app" / "public" / "_leads_real"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=20000)
    ap.add_argument("--url", default="http://localhost:5173/")
    args = ap.parse_args()

    src = pd.read_excel(ROOT / "leads.xlsx", sheet_name="leads", dtype=object,
                        keep_default_na=False)
    big_xlsx = ROOT / ".scale.xlsx"

    reps = (args.n // len(src)) + 1
    big = pd.concat([src] * reps, ignore_index=True).head(args.n)
    # ids and names must stay unique — build.py rejects duplicates, and React
    # keys would collide.
    big["id"] = [f"{v}-{i}" for i, v in enumerate(big["id"])]
    big["business_name"] = [f"{v} #{i + 1}" for i, v in enumerate(big["business_name"])]
    with pd.ExcelWriter(big_xlsx, engine="openpyxl") as xl:
        big.to_excel(xl, sheet_name="leads", index=False)

    if BACKUP.exists():
        shutil.rmtree(BACKUP)
    if LEADS.exists():
        shutil.move(str(LEADS), str(BACKUP))

    try:
        r = subprocess.run(
            [sys.executable, "-X", "utf8", str(ROOT / "pipeline" / "build.py"),
             "--xlsx", str(big_xlsx), "--out", str(LEADS)],
            capture_output=True, text=True, encoding="utf-8")
        print(r.stdout or r.stderr)
        if r.returncode != 0:
            return 1

        r = subprocess.run(["node", "scale_check.mjs", str(args.n)],
                           cwd=str(ROOT / "app"), text=True, encoding="utf-8",
                           env={**__import__("os").environ, "URL": args.url})
        return r.returncode
    finally:
        # The real deck must come back whatever happened above.
        if LEADS.exists():
            shutil.rmtree(LEADS)
        if BACKUP.exists():
            shutil.move(str(BACKUP), str(LEADS))
        big_xlsx.unlink(missing_ok=True)
        print("  real deck restored")


if __name__ == "__main__":
    sys.exit(main())
