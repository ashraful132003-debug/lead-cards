# Lead Card Slider

Turns a lead list into a deck of calling cards. One lead per card, WhatsApp
number front and centre, an **Open in WhatsApp** button, arrows to move through
the deck, and a one-tap **Log** so you remember who you messaged.

Every file you drop **appends into one de-duplicated master deck**, split into
**parts** you can filter by, with an **Overview** of who has logged what. Feed it
a Google Maps scrape **or any spreadsheet of your own** — CSV or Excel. Works for
**any niche, in any country**. Real estate in Jayanagar is only the sample data
— see [PRD.md](PRD.md) §2.

---

## Run it

```bash
cd app && npm install && npm run dev        # http://localhost:5173
```

**Drop a file on the page.** Pick the country the numbers are from, drop a CSV
or Excel file, give the batch a **part label**, and it appends into the master
deck. The file is read in your browser and never uploaded anywhere. No Python
needed for this path.

- A **raw Maps scrape** turns straight into cards — nothing to configure.
- **Any other sheet** gets a quick column-matching step (below).
- A **master export** dropped back in reloads the whole deck (see Google Sheets).

## The master deck

There is one growing list. Each dropped batch is appended to it and tagged with
the **part label** you type (e.g. `Batch A`, `Downtown`). Above the deck, chips
let you filter to **one part, several, or all**.

**De-duplication.** A lead is the same lead when its **name, phone and address**
all match. On append, any duplicate — already in the master or repeated inside
the batch — is **dropped on sight**, and the row already there is left untouched
(its owner and log status are never overwritten). So you can re-drop overlapping
scrapes safely.

The master persists in your browser (IndexedDB), so a reload shows the same deck.

## Log your outreach

Under each card:

- **Log** — a call status: **Messaged**, **Called**, **Replied**, or **Ignored**.
- **Owner** — assign the lead to exactly one of **Sahid**, **Anas**, or
  **Ashraful** (tap again to clear).

Both show as badges on the card. The **Overview** tab (button under the deck)
totals it all: leads, logged vs unlogged, WhatsApp-able, and a breakdown **by
owner, by status, and by part** — so you can see who has worked how much.

## Keep the master in Google Sheets

The app is a static site with no server, so the shared master lives in a Google
Sheet and the app reads and writes it as a file:

1. **Export master .xlsx** (button under the deck) — the whole deduped deck, one
   row per lead, with `part`, `assigned_to` (owner) and `status` columns.
2. Upload / paste that into your Google Sheet — that is the shared master.
3. To pick up the latest, **download the sheet** (File → Download → `.csv` or
   `.xlsx`) and **drop it back on the app**. It is recognised as a master file
   and reloads the whole deck — owners, statuses and parts intact — no part
   prompt, no re-mapping.

Everyone works from the same exported/imported master, so the dedup and the log
stay consistent across the three of you. (A dropped master **replaces** the local
deck, so export your own changes before importing someone else's.)

## Bring your own spreadsheet

Drop a `.xlsx` or `.csv` that isn't a Maps scrape and you get a **column
mapper**: your headers on the left, the card's fields on the right, already
guessed from the header names, with a live sample under each so a wrong guess is
obvious. Fix anything off, hit **Build**. Your headers don't have to match ours.

**The fields — 1 required, 11 optional:**

| Field | | What it is |
|---|---|---|
| Business name | **required** | The headline on every card |
| Phone / WhatsApp | optional | Any format — read for the country you pick |
| Owner / contact | optional | The person to ask for |
| Category | optional | What they do |
| Address | optional | Shown beneath the number |
| Website | optional | Ad and tracking links are dropped |
| Rating | optional | A number like 4.6 |
| Reviews (count) | optional | How many reviews |
| Review / quote | optional | One line shown on the card |
| Maps link | optional | Opens the listing in Google Maps |
| Instagram | optional | Handle or profile URL |
| Notes | optional | Your own notes, kept as-is |

A card needs nothing but a name. A name and a number is already useful — the
rest just sharpens it. Numbers are parsed with Google's libphonenumber, so a
landline or tollfree number shows **Call only**, never a dead WhatsApp link.

**Sample sheets to try** live in [`data/samples/`](data/samples/):

- `sample-us-coffee.xlsx` — clean headers that auto-map on sight *(pick United States)*
- `sample-uk-trades.xlsx` — awkward headers you match by hand; mixes WhatsApp mobiles and call-only landlines *(pick United Kingdom)*
- `sample-minimal.xlsx` — just a name and a number *(any country — the numbers are already international)*

Regenerate them with `cd app && node make_sample_sheets.mjs`.

## The Python pipeline (optional)

The browser does everything above with no Python. The pipeline is still here for
cleaning a raw scrape into an editable sheet, or keeping one as the record:

```bash
pip install pandas openpyxl phonenumbers pyyaml

python pipeline/clean.py --csv "data/google (8).csv"   # raw CSV -> leads.xlsx
#            ... open leads.xlsx, fill owner_name, fix any bad numbers ...
```

`clean.py` re-run **merges on `id`** and never overwrites `owner_name`,
`instagram_handle`, `notes`, or a number you fixed by hand. Drop the resulting
`leads.xlsx` on the app (it goes through the mapper) to bring it into the master.

> **Two cleaners, one set of rules.** The browser cleaner (`app/src/lib/clean.js`)
> and the pipeline (`pipeline/clean.py`) implement the same cleaning. That is a
> liability, so `app/verify_parity.mjs` checks them field-for-field on the same
> CSV and fails if they ever disagree. Both read their vocabulary from
> `config.yaml` (projected to `config.json` by `pipeline/emit_config.py`).

## Deploy it

The app is a static site — no backend, no database.

```bash
cd app && npm run build     # -> app/dist/  (~600 KB, drop it on any host)
```

`dist/` works from a domain root *and* from a subpath (`user.github.io/lead-cards/`)
without a rebuild. Netlify, Vercel, GitHub Pages, S3, or any static server. A
committed `config.json` and a `netlify.toml` mean the build is self-contained —
no Python at deploy time.

There is no data to deploy: leads live in the browser's master (and your Google
Sheet), not in the bundle. Re-deploy only when the code changes.

## A different country or niche

**In the browser:** just pick the country in the drop-zone picker. That's it.

**In the pipeline:** edit `config.yaml`, never the source.

```yaml
default_region: US        # the country the scrape came from (ISO 3166-1 alpha-2)
scrape_language: en       # the language Maps was scraped in
```

Phones are parsed with Google's libphonenumber, so the country is all a US,
German or Emirati scrape needs. Nothing in the code knows what a "Real estate
agency" is — category is a passthrough string, and every scraped row becomes a
card regardless of what it sells.

Scraped Maps in another language? Add that language's `open_status_terms` and
`hours_terms` to `config.yaml` — those words are how the cleaner tells an
opening-hours chip from an address. Then run `python pipeline/emit_config.py`
so the browser picks them up too.

`data/demo-zahnarzt-berlin.csv` is a five-row German dentist scrape kept as
proof: same code, only the country changes.

## Check it

Every claim in the PRD has a test. None of them trust the eye.

```bash
python pipeline/verify_data.py            # §9.1-8    the sample, defect by defect
python pipeline/verify_generality.py      # §9.7,9-15 the "not an India tool" tests
python pipeline/scale_test.py --n 20000   # proves the deck cost is constant

cd app
node verify_ui.mjs        # §9.16-24  the slider, driven in real Chromium
node verify_upload.mjs    # the drop zone, driven the way a person uses it
node verify_parity.mjs    # the browser cleaner == the pipeline cleaner
```

`verify_generality.py` greps the source for `+91`, `India`, `"IN"` and niche
strings, and carries a canary that proves the scanner still bites — a check
that cannot go red is worth nothing.

Measured on the 20,000-lead scale test: first card in **333 ms**, **158 KB**
fetched out of 12.7 MB of data, jump from card 1 to card 20,000 in **43 ms**,
exactly **1** card in the DOM.

## Layout

```
config.yaml              every region- and language-specific decision
data/                    raw scrape CSVs
data/samples/            example spreadsheets for the column mapper
leads.xlsx               the sheet a human edits (only if you use the Excel loop)
pipeline/
  clean.py               CSV -> leads.xlsx   (shift-safe, libphonenumber, merge-on-id)
  build.py               leads.xlsx -> sharded JSON
  emit_config.py         config.yaml -> app/public/config.json
  scale_test.py          builds a huge synthetic deck and measures it
  verify_*.py            the PRD's acceptance criteria
app/
  src/App.jsx            master-centric slider: parts filter, part prompt, tools
  src/Upload.jsx         the drop zone + country picker + columns guide
  src/CountrySelect.jsx  the searchable country combobox
  src/Mapper.jsx         the column mapper (your headers -> card fields)
  src/Card.jsx           one lead — number, WhatsApp/Call, status/owner/part badges
  src/Logger.jsx         status + single-owner controls under the deck
  src/Overview.jsx       counts by owner, status and part
  src/lib/master.js      the master deck: dedup (name+phone+address), IndexedDB, stats
  src/lib/masterExport.js  master <-> .xlsx for the Google Sheet loop
  src/lib/clean.js       the browser cleaner — same rules as clean.py
  src/lib/import.js      spreadsheet parse + auto-guess mapping + row -> card
  src/lib/log.js         the call-status vocabulary
  make_sample_sheets.mjs writes data/samples/*.xlsx
  public/config.json     generated from config.yaml (committed for static hosts)
```

## Things worth knowing

**The scrape shifts its own columns.** `W4Efsd 2`–`6` hold whatever chips a
listing had, so an address sits in column 3 for one lead and column 6 for the
next. `clean.py` classifies cells by shape, never by position. Reading them by
index prints "· Closes 7 pm" where an address belongs.

**Not every "review" is a review.** The `ah5Ghc` column mixes real customer
quotes with Maps attribute chips — 28 of the 64 non-empty cells in the sample
are "On-site services" and friends. Only quoted text reaches the card; an
attribute rendered as an italic quote would tell a caller a shop *said*
"On-site services".

**Not every number can take a WhatsApp message.** Landlines and tollfree numbers
are real numbers that WhatsApp will never reach. Those cards show `tel:` and say
"call only" — never a dead `wa.me` link.

**Re-running `clean.py` will not eat your edits.** It merges on `id` and never
overwrites `owner_name`, `instagram_handle`, `notes`, or a number you fixed by
hand. A hand-edited number that no longer parses is reported, not silently used.

**`libphonenumber-js` needs the `/max` metadata.** The default build ships "min"
metadata with no number-type data, so `getType()` returns `undefined`, every
number reads as not-a-mobile, and every card silently renders "call only" with
no WhatsApp link at all. `verify_parity.mjs` caught this; the import in
`src/lib/clean.js` must stay `libphonenumber-js/max`.
