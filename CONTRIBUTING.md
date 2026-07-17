# Contributing

Welcome. Read this before your first PR — most of it is short, and the one rule
in **§2** is the one that gets broken by accident.

## Setup

```bash
pip install pandas openpyxl phonenumbers pyyaml
python pipeline/emit_config.py     # config.yaml -> app/public/config.json (generated, not committed)

cd app && npm install && npm run dev    # http://localhost:5173
```

Open the page and drop `data/google (8).csv` on it. That is the whole app.

## The one rule: this is not a real-estate tool, and it is not an India tool

Real estate in Jayanagar is only the sample data. The tool must work for **any
niche, in any country** — dentists in Berlin, gyms in São Paulo, plumbers in
Manchester. See [PRD.md](PRD.md) §2.

In practice:

- **No hardcoded country.** No `+91`, no `"IN"`, no assumption about number
  length or mobile prefixes. Phones go through libphonenumber; the region is a
  parameter.
- **No hardcoded niche.** Nothing may read `category` and branch on it. It is a
  passthrough string.
- **No filtering.** Every scraped row becomes a card. The sample deliberately
  contains a lawyer, jewellers and a coworking space.
- **Config, not code.** A new country or language belongs in `config.yaml`.

`python pipeline/verify_generality.py` greps the source for exactly these and
fails the PR. It carries a canary that proves the scanner still bites, so you
cannot make it pass by weakening it.

> **Ask of every change:** *"Would this still be right for a taco truck in
> Mexico City?"* If no, it is wrong.

## Run the tests before you push

```bash
python pipeline/clean.py --csv "data/google (8).csv" --out leads.xlsx
python pipeline/verify_data.py            # the sample, defect by defect
python pipeline/verify_generality.py      # the §2 rule above
python pipeline/scale_test.py --n 20000   # the deck cost stays constant

cd app
node verify_parity.mjs      # browser cleaner == pipeline cleaner
node verify_upload.mjs      # drop a CSV, get cards
node verify_ui.mjs          # the slider, in real Chromium
```

They also run on every PR. Nothing here trusts the eye — if you claim a
behaviour, test it.

## Two cleaners, one set of rules

The cleaning logic exists **twice**: `pipeline/clean.py` and
`app/src/lib/clean.js`. That is a liability we accept so a dropped CSV needs no
Python.

**If you change one, change the other**, and `verify_parity.mjs` will tell you
if they disagree on any of 12 fields across the sample. Two cleaners that drift
are worse than one cleaner and no upload.

Both read their vocabulary from `config.yaml` — do not give either its own copy.

## Things that will bite you

**`libphonenumber-js` must be imported from `/max`.** The default build ships
"min" metadata with no number-type data, so `getType()` returns `undefined`,
every number reads as not-a-mobile, and every card silently renders "call only"
with no WhatsApp link. Nothing crashes; it just quietly stops working.

**Never read `W4Efsd 2`–`6` by position.** Those columns shift: one lead's
address sits in column 3, the next lead's in column 6. Classify by shape. See
PRD §4.1 A.

**Not every `ah5Ghc` is a review.** It mixes real quotes with Maps attribute
chips ("On-site services"). Only quoted text is a review — otherwise the card
tells a caller that a shop *said* "On-site services". See PRD §4.1 E.

**Do not repair mojibake unconditionally.** The sample is clean UTF-8; an
unguarded `latin-1 -> utf-8` transcode corrupts it. See PRD §4.1 B.

**`clean.py` must never clobber a human column.** It merges on `id` and leaves
`owner_name`, `instagram_handle`, `notes` and hand-fixed numbers alone. Somebody
typed those.

## What is honestly not built

- **WhatsApp is not verified.** `whatsapp_ok` means libphonenumber says the
  number is a mobile — not that a WhatsApp account exists on it. We never check.
  Doing it properly needs the WhatsApp Business API.
- **Instagram is not built.** `instagram_handle` is reserved and always blank.
  Google Maps does not carry it; it needs a separate scrape.
- **Owner names are not scraped.** Maps gives the business name, not the owner.
  Auto-guessing is off by default and should stay off — a wrong first name on a
  sales call is worse than no name.

Do not describe any of these as working. If you build one, prove it with a test.
