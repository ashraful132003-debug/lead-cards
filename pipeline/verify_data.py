"""Checks PRD §9 criteria 1-8 against the produced leads.xlsx. Exits non-zero on failure."""
import sys
from pathlib import Path
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from clean import COLUMNS  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
df = pd.read_excel(ROOT / "leads.xlsx", sheet_name="leads", dtype=object, keep_default_na=False)

fails = []
def check(n, desc, ok, detail=""):
    print(f"  [{'PASS' if ok else 'FAIL'}] {n:>2}. {desc}")
    if detail:
        print(f"          {detail}")
    if not ok:
        fails.append(n)

def row(name):
    m = df[df["business_name"].astype(str).str.strip() == name]
    return m.iloc[0] if len(m) else None

print("\nPRD §9 — data criteria, against the 100-row sample\n")

# 1
check(1, "leads.xlsx has the exact 17 columns of §5, in order",
      list(df.columns) == COLUMNS,
      f"got {len(df.columns)} cols" if list(df.columns) != COLUMNS else f"{len(COLUMNS)} columns")

# 2 — the three shift cases
shift_cases = {
    "Bhurani Real Estate":            ("418, 18th Main Rd",                       "098451 77451"),
    "Orian Estates":                  ("14, Thirumala nilaya, E End D Main Rd",   "095911 00008"),
    "Oraiyan Groups":                 (None,                                      "070262 44255"),
}
ok2, det2 = True, []
for name, (addr, phone) in shift_cases.items():
    r = row(name)
    if r is None:
        ok2 = False; det2.append(f"{name}: ROW MISSING"); continue
    got_addr, got_phone = str(r["address"]), str(r["phone_raw"])
    if addr and got_addr != addr:
        ok2 = False; det2.append(f"{name}: address={got_addr!r} want {addr!r}")
    if got_phone != phone:
        ok2 = False; det2.append(f"{name}: phone={got_phone!r} want {phone!r}")
    # An address must never be an hours/status chip — the classic shift bug.
    if any(t in got_addr for t in ("Closes", "Opens", "Open 24")):
        ok2 = False; det2.append(f"{name}: hours leaked into address: {got_addr!r}")
    det2.append(f"{name}: addr={got_addr[:44]!r} phone={got_phone!r}")
check(2, "address & phone correct for all three shift cases (§4.1 A)", ok2, "\n          ".join(det2))

# 3 — no mojibake anywhere
bad = set("Âã¯")
hits = [(r["business_name"], c, v) for _, r in df.iterrows() for c, v in r.items()
        if isinstance(v, str) and (set(v) & bad)]
check(3, "no cell contains Â, â or ¯", not hits, f"{len(hits)} hits: {hits[:3]}" if hits else "clean")

# 4 — ad links stripped
ok4, det4 = True, []
for name in ("Prestige Greenmoor", "Novel Business Park"):
    r = row(name)
    if r is None:
        ok4 = False; det4.append(f"{name}: ROW MISSING"); continue
    if str(r["domain"]).strip() or str(r["website_url"]).strip():
        ok4 = False; det4.append(f"{name}: domain={r['domain']!r} url={str(r['website_url'])[:40]!r}")
    else:
        det4.append(f"{name}: blank ✓")
check(4, "Prestige Greenmoor & Novel Business Park have blank domain/website", ok4, "\n          ".join(det4))
# and no ad host survived anywhere
leaked = df[df["website_url"].astype(str).str.contains("aclk|googleadservices", regex=True, na=False)]
check("4b", "no google ad link survives in any row", len(leaked) == 0,
      f"{len(leaked)} leaked" if len(leaked) else "none")

# 5 — the phone verdicts
cases5 = [
    ("Raj Diamonds, Jayanagar",   "", False, "fixed line"),
    ("Aadhar Housing Finance Ltd", "", False, "tollfree"),
    ("Top Real estate agency jayanagar", "+917019438212", True, "mobile"),
]
ok5, det5 = True, []
for name, want_num, want_ok, why in cases5:
    r = row(name)
    if r is None:
        ok5 = False; det5.append(f"{name}: ROW MISSING"); continue
    got_ok = bool(r["whatsapp_ok"])
    got_num = str(r["whatsapp_number"])
    if got_ok != want_ok or (want_num and got_num != want_num):
        ok5 = False
    det5.append(f"{name[:34]:<34} {got_num or '—':<15} ok={got_ok!s:<5} ({why})")
check(5, "Raj Diamonds & Aadhar are FALSE; Top Real estate is +917019438212 TRUE", ok5,
      "\n          ".join(det5))

# 6
r = row("Oraiyan Groups")
got = r["review_count"] if r is not None else None
check(6, "Oraiyan Groups review_count == 7648 as an integer",
      got == 7648 and isinstance(got, (int,)), f"got {got!r} ({type(got).__name__})")

# 8
check(8, "all 100 rows produce leads, nothing filtered by niche", len(df) == 100, f"{len(df)} rows")
kept = [n for n in ("Raj Diamonds, Jayanagar", "LEGAL SERVICES - LAWYERS IN BANGALORE",
                    "Novel Business Park", "Attica Gold Company - Gold Buyers In Jayanagar Bangalore")
        if row(n) is not None]
check("8b", "non-real-estate rows survive (jeweller, lawyer, coworking, gold buyer)",
      len(kept) == 4, f"kept {len(kept)}/4: {kept}")

print()
if fails:
    print(f"  {len(fails)} FAILED: {fails}\n")
    sys.exit(1)
print("  all data criteria pass\n")
