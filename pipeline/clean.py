"""
clean.py — raw Google Maps scrape CSV  ->  leads.xlsx

Implements PRD §4.1 (four defects), §5 (schema + merge-on-id), §6 (phones).

Nothing in this file knows what country the scrape came from or what a
"Real estate agency" is. Both live in config.yaml. See PRD §2.

    python pipeline/clean.py --csv "data/google (8).csv" --out leads.xlsx
"""

from __future__ import annotations

import argparse
import hashlib
import re
import sys
import unicodedata
from pathlib import Path
from urllib.parse import urlparse

import pandas as pd
import phonenumbers
import yaml
from phonenumbers import PhoneNumberType

ROOT = Path(__file__).resolve().parent.parent

# PRD §5 — the schema. Order is load-bearing; nothing downstream reorders it.
COLUMNS = [
    "id",
    "business_name",
    "owner_name",
    "whatsapp_number",
    "whatsapp_ok",
    "phone_raw",
    "phone_region",
    "domain",
    "website_url",
    "category",
    "address",
    "rating",
    "review_count",
    "review_snippet",
    "maps_url",
    "instagram_handle",
    "notes",
]

# PRD §5 — the script must never overwrite these. Somebody's manual work is here.
HUMAN_COLUMNS = ["owner_name", "instagram_handle", "notes"]

# Raw scrape columns (Google Maps DOM class names — stable across niches/countries).
COL_MAPS_URL = "hfpxzc href"
COL_NAME = "qBF1Pd"
COL_RATING = "MW4etd"
COL_REVIEWS = "UY7F9"
COL_CATEGORY = "W4Efsd"
COL_SNIPPET = "ah5Ghc"
COL_WEBSITE = "lcr4fd href"
COL_PHONE = "UsdlK"
# The unstable block. Never read by position — see classify_chips(). PRD §4.1 A.
COLS_CHIPS = ["W4Efsd 2", "W4Efsd 3", "W4Efsd 4", "W4Efsd 5", "W4Efsd 6"]


# --------------------------------------------------------------------------
# Defect B — mojibake (PRD §4.1 B)
# --------------------------------------------------------------------------

# Signature of UTF-8 that was decoded as Latin-1 somewhere upstream.
MOJIBAKE_RE = re.compile(r"[ÂÃ][\x80-\xBF]|â€|Ã©|Ã¼")


def repair_mojibake(s: str) -> str:
    """Undo a UTF-8-read-as-Latin-1 round trip, but only when it actually happened.

    The guard matters more than the repair. The reference sample is clean UTF-8
    (bytes C2 B7 = '·'), and applying this unconditionally would corrupt it.
    Only text carrying the signature is touched.
    """
    if not s or not MOJIBAKE_RE.search(s):
        return s
    try:
        return s.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return s  # Not the corruption we thought it was. Leave it alone.


def clean_cell(v) -> str:
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return ""
    s = repair_mojibake(str(v))
    s = s.replace(" ", " ").replace(" ", " ")  # narrow / non-breaking spaces
    # Private-use glyphs: Maps' icon font leaks these into the CSV as junk cells.
    s = "".join(ch for ch in s if not (0xE000 <= ord(ch) <= 0xF8FF))
    return s.strip()


# --------------------------------------------------------------------------
# Defect A — the columns shift (PRD §4.1 A)
# --------------------------------------------------------------------------

TIME_RE = re.compile(r"\d{1,2}(:\d{2})?\s*(am|pm)\b|\d{1,2}:\d{2}", re.I)


class Vocab:
    """Language-dependent terms, loaded from config. Never hardcoded."""

    def __init__(self, cfg: dict):
        lang = cfg.get("scrape_language", "en")
        self.status = [t.casefold() for t in cfg.get("open_status_terms", {}).get(lang, [])]
        self.hours = [t.casefold() for t in cfg.get("hours_terms", {}).get(lang, [])]
        self.separators = set(cfg.get("separator_glyphs", []))

    def is_separator(self, s: str) -> bool:
        return s in self.separators or all(c in self.separators or c.isspace() for c in s)

    def is_status(self, s: str) -> bool:
        return s.casefold() in self.status

    def is_hours(self, s: str) -> bool:
        low = s.casefold()
        return any(t in low for t in self.hours) or bool(TIME_RE.search(s))


def strip_separator_prefix(s: str, vocab: Vocab) -> str:
    """'· Closes 9 pm' -> 'Closes 9 pm'. Maps prefixes chips with a separator."""
    while s and (s[0] in vocab.separators):
        s = s[1:].strip()
    return s


def classify_chips(cells: list[str], vocab: Vocab, region: str) -> dict:
    """Classify the unstable W4Efsd block by *shape*, never by position.

    PRD §4.1 A: fields slide left when a listing is missing a chip, so
    Bhurani's address sits in W4Efsd 3 while Orian Estates' sits in W4Efsd 6.
    Reading these by index silently prints '· Closes 7 pm' where an address
    should be. First match wins; each cell is consumed once.
    """
    out = {"phone": "", "status": "", "hours": "", "address": ""}
    leftover: list[str] = []

    for raw in cells:
        s = strip_separator_prefix(clean_cell(raw), vocab)
        if not s or vocab.is_separator(s):
            continue
        if not out["phone"] and parse_phone(s, region)[0] is not None:
            out["phone"] = s
        elif not out["status"] and vocab.is_status(s):
            out["status"] = s
        elif not out["hours"] and vocab.is_hours(s):
            out["hours"] = s
        else:
            leftover.append(s)

    if leftover:
        # Longest survivor is the address — a real address always outruns stray chips.
        out["address"] = max(leftover, key=len)

    return out


# --------------------------------------------------------------------------
# Defect D + PRD §6 — phones, international by construction
# --------------------------------------------------------------------------

# libphonenumber types on which WhatsApp can plausibly work.
# FIXED_LINE_OR_MOBILE is included deliberately: several plans (the US notably)
# genuinely cannot tell the two apart, and excluding it blanks a US scrape.
WHATSAPP_TYPES = {PhoneNumberType.MOBILE, PhoneNumberType.FIXED_LINE_OR_MOBILE}


def parse_phone(raw: str, region: str):
    """-> (PhoneNumber | None, resolved_region | '')."""
    s = clean_cell(raw)
    if not s or not any(c.isdigit() for c in s):
        return None, ""
    try:
        num = phonenumbers.parse(s, None if s.strip().startswith("+") else region)
    except phonenumbers.NumberParseException:
        return None, ""
    if not phonenumbers.is_valid_number(num):
        return None, ""
    return num, phonenumbers.region_code_for_number(num) or ""


def phone_fields(raw: str, region: str) -> dict:
    num, resolved = parse_phone(raw, region)
    if num is None:
        return {
            "whatsapp_number": "",
            "whatsapp_ok": False,
            "phone_raw": clean_cell(raw),
            "phone_region": "",
        }
    return {
        "whatsapp_number": phonenumbers.format_number(
            num, phonenumbers.PhoneNumberFormat.E164
        ),
        "whatsapp_ok": phonenumbers.number_type(num) in WHATSAPP_TYPES,
        "phone_raw": clean_cell(raw),
        "phone_region": resolved,
    }


# --------------------------------------------------------------------------
# Defect C + the rest of the field work
# --------------------------------------------------------------------------


def website_fields(raw: str, ad_hosts: set[str]) -> dict:
    """Reject Google's own ad/tracking links posing as the lead's website (§4.1 C)."""
    url = clean_cell(raw)
    if not url:
        return {"domain": "", "website_url": ""}
    try:
        parsed = urlparse(url)
    except ValueError:
        return {"domain": "", "website_url": ""}
    host = (parsed.hostname or "").casefold()
    if not host or host in ad_hosts:
        return {"domain": "", "website_url": ""}
    display = host[4:] if host.startswith("www.") else host
    try:  # IDN domains read as Unicode, not punycode (PRD §5).
        display = display.encode("ascii").decode("idna") if "xn--" in display else display
    except (UnicodeError, UnicodeDecodeError):
        pass
    return {"domain": display, "website_url": url}


def parse_review_count(raw: str):
    """'(7,648)' -> 7648. '(7.648)' in a German scrape -> 7648 too."""
    s = clean_cell(raw)
    digits = re.sub(r"[^\d]", "", s)
    return int(digits) if digits else ""


def parse_rating(raw: str):
    s = clean_cell(raw).replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return ""


def parse_snippet(raw: str) -> str:
    """Return the review, or '' when this cell is not a review at all.

    The scrape puts two unrelated things in one column: a quoted customer review
    ('"Extremely reliable and professional."') and a bare Maps attribute chip
    ('On-site services', 'In-store shopping'). The card renders this field as an
    italic quote, so passing an attribute through makes the UI tell the caller
    that a shop *said* "On-site services". Only the quote mark separates them:
    28 of the 64 non-empty cells in the reference sample are not reviews.
    """
    s = clean_cell(raw)
    s = re.sub(r"\s+", " ", s).strip()
    if not s.startswith('"'):
        return ""  # an attribute chip, not something a customer said
    return s.strip('"').strip()


def slugify(name: str, seen: set[str]) -> str:
    """Stable, Unicode-safe id. React's key and the merge key — it must never drift."""
    norm = unicodedata.normalize("NFKD", name)
    ascii_ish = norm.encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", ascii_ish).strip("-").lower()
    if not slug:
        # Non-Latin name with no transliteration — hash it. Still stable, still usable.
        slug = "x" + hashlib.sha1(name.encode("utf-8")).hexdigest()[:10]
    base, n = slug, 2
    while slug in seen:
        slug, n = f"{base}-{n}", n + 1
    seen.add(slug)
    return slug


def prefill_owner_name(business_name: str, cfg: dict, region: str) -> str:
    """PRD §5.1 — off unless config opts a region in. When unsure, blank."""
    hints = (cfg.get("person_name_hints") or {}).get(region)
    if not hints:
        return ""
    name = business_name.strip()
    for suffix in hints.get("company_suffixes", []):
        if suffix.casefold() in name.casefold():
            return ""
    tokens = [t for t in name.split() if t]
    if len(tokens) > int(hints.get("max_tokens", 3)):
        return ""
    real = [t for t in tokens if not re.fullmatch(r"[A-Z]\.?", t)]
    return real[-1] if real else ""


# --------------------------------------------------------------------------
# Merge (PRD §5) — the rule that protects manual work
# --------------------------------------------------------------------------


def merge_preserving_human_edits(fresh: pd.DataFrame, out_path: Path) -> tuple[pd.DataFrame, int]:
    """Re-running must never clobber a human column. Merge on id.

    Losing somebody's hand-typed owner_name once destroys trust in the whole
    pipeline, so this is a hard rule rather than a nicety (PRD §5).
    """
    if not out_path.exists():
        return fresh, 0

    prior = pd.read_excel(out_path, sheet_name="leads", dtype=object)
    if "id" not in prior.columns:
        return fresh, 0

    prior = prior.set_index("id")
    preserved = 0
    merged = fresh.copy()

    for i, row in merged.iterrows():
        rid = row["id"]
        if rid not in prior.index:
            continue
        old = prior.loc[rid]
        for col in HUMAN_COLUMNS:
            val = old.get(col, "")
            if pd.notna(val) and str(val).strip():
                merged.at[i, col] = val
                preserved += 1
        # A human-corrected number outranks the scrape's. Only honour it if
        # it still parses — a typo shouldn't silently ship a dead wa.me link.
        old_num = old.get("whatsapp_number", "")
        if pd.notna(old_num) and str(old_num).strip():
            old_num = str(old_num).strip()
            if old_num != row["whatsapp_number"]:
                num, resolved = parse_phone(old_num, "")
                if num is not None:
                    merged.at[i, "whatsapp_number"] = phonenumbers.format_number(
                        num, phonenumbers.PhoneNumberFormat.E164
                    )
                    merged.at[i, "whatsapp_ok"] = (
                        phonenumbers.number_type(num) in WHATSAPP_TYPES
                    )
                    merged.at[i, "phone_region"] = resolved
                    preserved += 1
                else:
                    print(
                        f"  ! {rid}: hand-edited number {old_num!r} does not parse — "
                        f"keeping the scraped one",
                        file=sys.stderr,
                    )

    return merged, preserved


# --------------------------------------------------------------------------


def build_row(raw: dict, cfg: dict, vocab: Vocab, region: str, ad_hosts: set, seen: set) -> dict:
    name = clean_cell(raw.get(COL_NAME))
    chips = classify_chips([raw.get(c) for c in COLS_CHIPS], vocab, region)

    # The phone lives in its own column, but shape-check anyway: if that column
    # is empty or junk and a chip parses as a number, take the chip. Costs
    # nothing and survives a scraper that shifts one more column than we saw.
    phone_raw = clean_cell(raw.get(COL_PHONE)) or chips["phone"]

    row = {
        "id": slugify(name, seen),
        "business_name": name,
        "owner_name": prefill_owner_name(name, cfg, region),
        **phone_fields(phone_raw, region),
        **website_fields(raw.get(COL_WEBSITE), ad_hosts),
        "category": clean_cell(raw.get(COL_CATEGORY)),
        "address": chips["address"],
        "rating": parse_rating(raw.get(COL_RATING)),
        "review_count": parse_review_count(raw.get(COL_REVIEWS)),
        "review_snippet": parse_snippet(raw.get(COL_SNIPPET)),
        "maps_url": clean_cell(raw.get(COL_MAPS_URL)),
        "instagram_handle": "",
        "notes": "",
    }
    return row


def main() -> int:
    ap = argparse.ArgumentParser(description="Clean a Maps scrape into leads.xlsx")
    ap.add_argument("--csv", required=True, help="raw scrape CSV")
    ap.add_argument("--out", default=str(ROOT / "leads.xlsx"))
    ap.add_argument("--config", default=str(ROOT / "config.yaml"))
    args = ap.parse_args()

    cfg = yaml.safe_load(Path(args.config).read_text(encoding="utf-8")) or {}
    region = cfg.get("default_region", "")
    vocab = Vocab(cfg)
    ad_hosts = {h.casefold() for h in cfg.get("ad_link_hosts", [])}

    csv_path = Path(args.csv)
    out_path = Path(args.out)

    # PRD §4.1 B — read as UTF-8 explicitly, never let the platform guess.
    df = pd.read_csv(csv_path, dtype=object, encoding="utf-8", keep_default_na=False)

    missing = [c for c in (COL_NAME, COL_CATEGORY) if c not in df.columns]
    if missing:
        print(f"error: {csv_path.name} is missing {missing} — is this a Maps scrape?",
              file=sys.stderr)
        return 1

    rows_in = len(df)
    seen: set[str] = set()
    rows = [
        build_row(rec, cfg, vocab, region, ad_hosts, seen)
        for rec in df.to_dict("records")
        if clean_cell(rec.get(COL_NAME))  # nameless rows are scraper padding, not leads
    ]

    fresh = pd.DataFrame(rows, columns=COLUMNS)
    merged, preserved = merge_preserving_human_edits(fresh, out_path)

    with pd.ExcelWriter(out_path, engine="openpyxl") as xl:
        merged.to_excel(xl, sheet_name="leads", index=False)

    # PRD §8 — the summary. A spike in off-region is how you find out the
    # config is wrong *before* a hundred cards ship with mangled numbers.
    no_wa = int((~merged["whatsapp_ok"].astype(bool)).sum())
    no_domain = int((merged["domain"] == "").sum())
    off_region = merged[
        (merged["phone_region"] != "") & (merged["phone_region"] != region)
    ]

    print(f"\n  {csv_path.name}  ->  {out_path.name}")
    print(f"  region            {region}   language {cfg.get('scrape_language')}")
    print(f"  rows in           {rows_in}")
    print(f"  rows written      {len(merged)}")
    print(f"  whatsapp_ok=FALSE {no_wa}")
    print(f"  no domain         {no_domain}")
    print(f"  off-region        {len(off_region)}"
          + (f"  <-- check default_region!" if len(off_region) > len(merged) * 0.2 else ""))
    if preserved:
        print(f"  human cells kept   {preserved}")
    print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
