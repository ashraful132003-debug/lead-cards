"""
build.py — leads.xlsx  ->  app/public/leads/{meta.json, 0000.json, 0001.json, ...}

Sharded on purpose. The deck must cost the same to open at 100 leads and at
100,000: the app fetches only the shard it needs, so nothing about start-up
time or memory scales with the size of the scrape. Data also stays out of the
JS bundle, which means new leads need no rebuild — drop in new shards and go.

Fails loudly on a malformed sheet rather than shipping a broken card (PRD §8).
Never runs clean.py as a side effect: the human edit happens between the two.

    python pipeline/build.py
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

import pandas as pd
import phonenumbers

sys.path.insert(0, str(Path(__file__).resolve().parent))
from clean import COLUMNS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent

# Leads per shard. Small enough that the first card paints immediately on a
# slow connection, large enough that arrowing through a deck rarely waits.
SHARD_SIZE = 250


def s(v) -> str:
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return ""
    return str(v).strip()


def display_number(e164: str) -> str:
    """Group the digits the way that number's own country groups them (PRD §6).

    +917019438212 -> '+91 70194 38212'    +14155552671 -> '+1 415-555-2671'
    """
    if not e164:
        return ""
    try:
        num = phonenumbers.parse(e164, None)
    except phonenumbers.NumberParseException:
        return e164
    return phonenumbers.format_number(num, phonenumbers.PhoneNumberFormat.INTERNATIONAL)


def to_lead(r: dict) -> dict:
    e164 = s(r["whatsapp_number"])
    ok = str(r["whatsapp_ok"]).strip().upper() in ("TRUE", "1", "YES")

    rating = s(r["rating"])
    count = s(r["review_count"])

    return {
        "id": s(r["id"]),
        "businessName": s(r["business_name"]),
        "ownerName": s(r["owner_name"]),
        "phoneE164": e164,
        "phoneDisplay": display_number(e164),
        # wa.me wants the digits with no '+'. Only ever emitted when ok is true,
        # so the UI cannot render a link that opens a dead chat (PRD §6).
        "waLink": f"https://wa.me/{e164.lstrip('+')}" if (ok and e164) else "",
        "whatsappOk": ok,
        "domain": s(r["domain"]),
        "websiteUrl": s(r["website_url"]),
        "category": s(r["category"]),
        "address": s(r["address"]),
        "rating": float(rating) if rating else None,
        "reviewCount": int(float(count)) if count else None,
        "reviewSnippet": s(r["review_snippet"]),
        "mapsUrl": s(r["maps_url"]),
    }


def die(msg: str) -> int:
    print(f"error: {msg}", file=sys.stderr)
    return 1


def main() -> int:
    ap = argparse.ArgumentParser(description="leads.xlsx -> sharded leads/")
    ap.add_argument("--xlsx", default=str(ROOT / "leads.xlsx"))
    ap.add_argument("--out", default=str(ROOT / "app" / "public" / "leads"))
    ap.add_argument("--shard-size", type=int, default=SHARD_SIZE)
    args = ap.parse_args()

    xlsx, out = Path(args.xlsx), Path(args.out)

    if not xlsx.exists():
        return die(f"{xlsx} not found. Run clean.py first.")

    try:
        df = pd.read_excel(xlsx, sheet_name="leads", dtype=object, keep_default_na=False)
    except ValueError as e:
        return die(f"cannot read sheet 'leads' from {xlsx.name}: {e}")

    missing = [c for c in COLUMNS if c not in df.columns]
    if missing:
        return die(f"{xlsx.name} is missing columns {missing}.\n"
                   f"       The sheet must keep the §5 schema. Re-run clean.py.")
    if df.empty:
        return die(f"{xlsx.name} has no rows — nothing to build.")

    leads = [to_lead(r) for r in df.to_dict("records")]

    blank = [i for i, l in enumerate(leads) if not l["id"]]
    if blank:
        return die(f"rows {blank[:5]} have a blank id. id is the React key and the "
                   f"merge key; it cannot be empty.")

    counts: dict[str, int] = {}
    for l in leads:
        counts[l["id"]] = counts.get(l["id"], 0) + 1
    dupes = sorted(k for k, v in counts.items() if v > 1)
    if dupes:
        return die(f"duplicate ids {dupes[:5]}. React keys must be unique.")

    # A wa.me link on a number we flagged unusable is the exact bug §6 exists to
    # prevent. Catch it here rather than letting a dead chat ship to a caller.
    bad = [l["id"] for l in leads if l["waLink"] and not l["whatsappOk"]]
    if bad:
        return die(f"{bad[:5]} carry a wa.me link but whatsappOk is false.")

    size = max(1, args.shard_size)
    shards = [leads[i:i + size] for i in range(0, len(leads), size)]

    if out.exists():
        shutil.rmtree(out)  # stale shards from a bigger previous run must not linger
    out.mkdir(parents=True, exist_ok=True)

    for n, chunk in enumerate(shards):
        (out / f"{n:04d}.json").write_text(
            json.dumps(chunk, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    meta = {"total": len(leads), "shardSize": size, "shards": len(shards)}
    (out / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    total_kb = sum(p.stat().st_size for p in out.glob("*.json")) / 1024
    biggest_kb = max(p.stat().st_size for p in out.glob("[0-9]*.json")) / 1024

    print(f"\n  {xlsx.name}  ->  {out.relative_to(ROOT)}/")
    print(f"  leads            {len(leads)}")
    print(f"  shards           {len(shards)} x {size}"
          f"   ({biggest_kb:.0f} KB fetched per card turn, {total_kb:.0f} KB total)")
    print(f"  whatsapp-ready   {sum(1 for l in leads if l['whatsappOk'])}")
    print(f"  call-only        {sum(1 for l in leads if l['phoneE164'] and not l['whatsappOk'])}")
    print(f"  no number        {sum(1 for l in leads if not l['phoneE164'])}")
    print(f"  with a domain    {sum(1 for l in leads if l['domain'])}")
    print(f"  with owner name  {sum(1 for l in leads if l['ownerName'])}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
