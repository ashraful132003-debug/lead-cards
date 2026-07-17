"""Checks PRD §9 criteria 7 and 9-15 — the merge rule and the §2 generality tests.

These are the ones that matter. Everything here is about proving the tool is not
secretly an India-and-real-estate tool wearing a config file as a disguise.
"""
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pandas as pd
import phonenumbers
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from clean import phone_fields, WHATSAPP_TYPES  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PIPE = ROOT / "pipeline"
TMP = ROOT / ".verify_tmp"

fails = []
def check(n, desc, ok, detail=""):
    print(f"  [{'PASS' if ok else 'FAIL'}] {n:>3}. {desc}")
    if detail:
        for line in str(detail).splitlines():
            print(f"           {line}")
    if not ok:
        fails.append(n)

def run_clean(csv, out, cfg):
    return subprocess.run(
        [sys.executable, "-X", "utf8", str(PIPE / "clean.py"),
         "--csv", str(csv), "--out", str(out), "--config", str(cfg)],
        capture_output=True, text=True, encoding="utf-8", cwd=str(ROOT),
    )

TMP.mkdir(exist_ok=True)
SAMPLE = ROOT / "data" / "google (8).csv"

print("\nPRD §9 — merge rule + §2 generality\n")

# ---- 7. re-running must not wipe a human edit -----------------------------
work = TMP / "merge.xlsx"
if work.exists():
    work.unlink()
run_clean(SAMPLE, work, ROOT / "config.yaml")

df = pd.read_excel(work, sheet_name="leads", dtype=object, keep_default_na=False)
target = df.loc[df["business_name"] == "Bhurani Real Estate"].index[0]
df.at[target, "owner_name"] = "Ashraf"
df.at[target, "notes"] = "called tue, asked for a callback"
df.at[target, "instagram_handle"] = "@bhurani.re"
# A human correcting a number by hand must also survive, and be re-normalised.
df.at[target, "whatsapp_number"] = "+91 98451 77451"
with pd.ExcelWriter(work, engine="openpyxl") as xl:
    df.to_excel(xl, sheet_name="leads", index=False)

run_clean(SAMPLE, work, ROOT / "config.yaml")  # second pass over the same file
after = pd.read_excel(work, sheet_name="leads", dtype=object, keep_default_na=False)
r = after.loc[after["business_name"] == "Bhurani Real Estate"].iloc[0]

kept = {
    "owner_name": str(r["owner_name"]) == "Ashraf",
    "notes": "callback" in str(r["notes"]),
    "instagram_handle": str(r["instagram_handle"]) == "@bhurani.re",
    "whatsapp_number renormalised": str(r["whatsapp_number"]) == "+919845177451",
}
check(7, "editing the Excel then re-running clean.py preserves human cells",
      all(kept.values()),
      "\n".join(f"{k:<30} {'kept' if v else 'LOST'}" for k, v in kept.items()))

# ---- 9. no hardcoded region or niche in source ----------------------------
BANNED = [
    (r"\+91", "hardcoded India dialling code"),
    (r"\bIndia\b", "hardcoded country name"),
    (r"\bReal estate\b", "hardcoded niche"),
    (r"\bJayanagar\b", "hardcoded locality"),
    (r"[\"']IN[\"']", "hardcoded region literal"),
    (r"[6-9]\[6-9\]|starts?with\(.6", "hand-rolled mobile-prefix rule"),
]
SOURCES = [p for p in list(PIPE.glob("*.py")) + list((ROOT / "app" / "src").rglob("*.js*"))
           if not p.name.startswith("verify_")]


def prose_lines(path: Path, text: str) -> set[int]:
    """Line numbers that are docstrings or comments — prose, not behaviour.

    Only these are exempt. A real string literal like region = "IN" is still a
    violation and must still be caught, so this must not blanket-skip strings.
    """
    out: set[int] = set()
    in_block = False
    for i, line in enumerate(text.splitlines(), 1):
        s = line.strip()
        if s.startswith("#") or s.startswith("//"):
            out.add(i)
        # JS/JSX block comments, including the JSX {/* ... */} form.
        if in_block:
            out.add(i)
            if "*/" in s:
                in_block = False
            continue
        opened = s.find("/*")
        if opened != -1 and (s.startswith("/*") or s.startswith("{/*") or s.startswith("*")):
            out.add(i)
            if "*/" not in s[opened:]:
                in_block = True
    if path.suffix == ".py":
        import ast
        tree = ast.parse(text)
        for node in ast.walk(tree):
            # A bare string expression statement is a docstring by definition.
            if (isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant)
                    and isinstance(node.value.value, str)):
                out.update(range(node.lineno, (node.end_lineno or node.lineno) + 1))
    return out


hits = []
for p in SOURCES:
    text = p.read_text(encoding="utf-8")
    exempt = prose_lines(p, text)
    for i, line in enumerate(text.splitlines(), 1):
        if i in exempt:
            continue
        for pat, why in BANNED:
            if re.search(pat, line):
                hits.append(f"{p.name}:{i}  {why}  ->  {line.strip()[:60]}")
check(9, "no +91 / India / 'IN' / niche strings in source (config & tests excluded)",
      not hits, "\n".join(hits) if hits else f"{len(SOURCES)} source files clean")

# A green check that cannot go red is worth nothing. Prove the scanner bites:
# feed it code that really does hardcode a region, and confirm it is caught
# even though the same words sit harmlessly in a docstring above.
canary = TMP / "canary.py"
canary.write_text(
    '"""A docstring mentioning Real estate and India must NOT trip the scanner."""\n'
    'DEFAULT = "IN"          # this line must trip it\n'
    'PREFIX = "+91"          # and this one\n',
    encoding="utf-8")
ctext = canary.read_text(encoding="utf-8")
cexempt = prose_lines(canary, ctext)
caught = {why for i, line in enumerate(ctext.splitlines(), 1) if i not in cexempt
          for pat, why in BANNED if re.search(pat, line)}

# The JSX path matters just as much — the app source is where a hardcoded
# country would actually reach a caller's screen.
canary_jsx = TMP / "canary.jsx"
canary_jsx.write_text(
    '{/* A JSX comment naming Real estate and +91 must NOT trip the scanner. */}\n'
    'const PREFIX = "+91"     // this line must trip it\n'
    '/* multi-line comment\n'
    '   mentioning India and +91 across lines\n'
    '   must stay exempt */\n'
    'const R = "IN"           // and this line must trip it\n',
    encoding="utf-8")
jtext = canary_jsx.read_text(encoding="utf-8")
jexempt = prose_lines(canary_jsx, jtext)
jcaught = {i for i, line in enumerate(jtext.splitlines(), 1) if i not in jexempt
           for pat, _ in BANNED if re.search(pat, line)}

must_catch = {"hardcoded India dialling code", "hardcoded region literal"}
missed = must_catch - caught
py_prose_ok = 1 in cexempt                       # docstring must be exempt
jsx_prose_ok = {1, 3, 4, 5}.issubset(jexempt)    # JSX + block comments exempt
jsx_bites = jcaught == {2, 6}                    # exactly the two real code lines

check("9b", "the §9 scanner actually catches a real violation (py + jsx canary)",
      not missed and py_prose_ok and jsx_prose_ok and jsx_bites,
      f"py  caught {sorted(caught)}; docstring exempt: {py_prose_ok}\n"
      f"jsx caught lines {sorted(jcaught)} (want 2, 6); comment lines exempt: {jsx_prose_ok}")
canary.unlink()
canary_jsx.unlink()

# ---- 10-12. other countries, via config only -----------------------------
cases = [
    ("US", "(415) 555-2671", "+14155552671", True,  "US mobile/fixed-or-mobile"),
    ("GB", "020 7946 0958",  "+442079460958", False, "UK landline"),
    ("AE", "050 123 4567",   "+971501234567", True,  "UAE mobile"),
    ("DE", "0151 23456789",  "+4915123456789", True, "German mobile"),
    ("BR", "(11) 96123-4567", "+5511961234567", True, "Brazilian mobile"),
]
for i, (region, raw, want_num, want_ok, why) in zip((10, 11, 12, "12b", "12c"), cases):
    got = phone_fields(raw, region)
    ok = got["whatsapp_number"] == want_num and bool(got["whatsapp_ok"]) == want_ok
    disp = ""
    if got["whatsapp_number"]:
        n = phonenumbers.parse(got["whatsapp_number"], None)
        disp = phonenumbers.format_number(n, phonenumbers.PhoneNumberFormat.INTERNATIONAL)
    check(i, f"{why}: {raw}  ->  {want_num}, ok={want_ok}", ok,
          f"got {got['whatsapp_number'] or '—'}  ok={got['whatsapp_ok']}  "
          f"region={got['phone_region']}  displayed {disp!r}")

# ---- 13. changing default_region needs no code edit -----------------------
us_csv = TMP / "us_scrape.csv"
us_csv.write_text(
    '"hfpxzc href","qBF1Pd","MW4etd","UY7F9","W4Efsd","W4Efsd 2","W4Efsd 3","W4Efsd 4",'
    '"W4Efsd 5","W4Efsd 6","UsdlK","Cw1rxd","R8c4Qb","Jn12ke src","ah5Ghc","lcr4fd href",'
    '"Cw1rxd 2","R8c4Qb 2"\n'
    '"https://maps.google.com/x","Taqueria El Sol","4.7","(312)","Taco restaurant","·",'
    '"1521 Mission St","Open","· Closes 11 pm","·","(415) 555-2671","","Website","",'
    '"""Best al pastor in the Mission.""","https://www.elsol-sf.com/","","Directions"\n',
    encoding="utf-8")

us_cfg = TMP / "config_us.yaml"
cfg = yaml.safe_load((ROOT / "config.yaml").read_text(encoding="utf-8"))
cfg["default_region"] = "US"
us_cfg.write_text(yaml.safe_dump(cfg, allow_unicode=True), encoding="utf-8")

us_out = TMP / "us.xlsx"
if us_out.exists():
    us_out.unlink()
proc = run_clean(us_csv, us_out, us_cfg)
if proc.returncode != 0:
    check(13, "config-only region switch to US", False, proc.stderr[-400:])
else:
    u = pd.read_excel(us_out, sheet_name="leads", dtype=object, keep_default_na=False).iloc[0]
    ok13 = (str(u["whatsapp_number"]) == "+14155552671" and bool(u["whatsapp_ok"])
            and str(u["phone_region"]) == "US" and str(u["address"]) == "1521 Mission St")
    check(13, "switching default_region to US in config alone parses a US scrape", ok13,
          f"number={u['whatsapp_number']} ok={u['whatsapp_ok']} region={u['phone_region']}\n"
          f"address={u['address']!r}")

    # ---- 15. category is never branched on --------------------------------
    ok15 = (str(u["category"]) == "Taco restaurant" and str(u["domain"]) == "elsol-sf.com"
            and str(u["business_name"]) == "Taqueria El Sol")
    check(15, "a 'Taco restaurant' row cleans identically — nothing branches on category",
          ok15, f"category={u['category']!r} domain={u['domain']!r} id={u['id']!r}")

# ---- 14. non-Latin names survive and get a usable id ---------------------
ar_csv = TMP / "ar_scrape.csv"
ar_csv.write_text(
    '"hfpxzc href","qBF1Pd","MW4etd","UY7F9","W4Efsd","W4Efsd 2","W4Efsd 3","W4Efsd 4",'
    '"W4Efsd 5","W4Efsd 6","UsdlK","Cw1rxd","R8c4Qb","Jn12ke src","ah5Ghc","lcr4fd href",'
    '"Cw1rxd 2","R8c4Qb 2"\n'
    '"https://maps.google.com/y","مطعم الشرق للعقارات","4.6","(88)","Real estate agency","·",'
    '"شارع الشيخ زايد","Open","· Closes 9 pm","·","050 123 4567","","Website","",'
    '"""خدمة ممتازة""","https://alsharq.ae/","","Directions"\n'
    '"https://maps.google.com/z","日本橋不動産","4.2","(41)","Real estate agency","·",'
    '"東京都中央区日本橋","Open","· Closes 6 pm","·","050 987 6543","","Website","",'
    '"""丁寧な対応でした""","https://nihonbashi.example/","","Directions"\n',
    encoding="utf-8")
ar_cfg = TMP / "config_ae.yaml"
cfg2 = yaml.safe_load((ROOT / "config.yaml").read_text(encoding="utf-8"))
cfg2["default_region"] = "AE"
ar_cfg.write_text(yaml.safe_dump(cfg2, allow_unicode=True), encoding="utf-8")
ar_out = TMP / "ar.xlsx"
if ar_out.exists():
    ar_out.unlink()
proc = run_clean(ar_csv, ar_out, ar_cfg)
if proc.returncode != 0:
    check(14, "Arabic / Japanese rows clean without crashing", False, proc.stderr[-400:])
else:
    a = pd.read_excel(ar_out, sheet_name="leads", dtype=object, keep_default_na=False)
    ids = [str(x) for x in a["id"]]
    ok14 = (
        len(a) == 2
        and str(a.iloc[0]["business_name"]) == "مطعم الشرق للعقارات"
        and str(a.iloc[0]["address"]) == "شارع الشيخ زايد"
        and str(a.iloc[0]["whatsapp_number"]) == "+971501234567"
        and all(ids) and len(set(ids)) == 2          # usable and unique
        and all(re.fullmatch(r"[a-z0-9-]+", i) for i in ids)  # safe as a React key
    )
    check(14, "Arabic & Japanese names survive with a usable, unique, stable id", ok14,
          f"names  {[str(x) for x in a['business_name']]}\n"
          f"ids    {ids}\n"
          f"phone  {a.iloc[0]['whatsapp_number']}  region {a.iloc[0]['phone_region']}")

shutil.rmtree(TMP, ignore_errors=True)

print()
if fails:
    print(f"  {len(fails)} FAILED: {fails}\n")
    sys.exit(1)
print("  all generality criteria pass\n")
