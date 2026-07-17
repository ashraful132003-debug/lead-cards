# Lead Card Slider

Turns a lead list into a deck of calling cards. One lead per card, WhatsApp
number front and centre, an **Open in WhatsApp** button, arrows to move through
the deck, and a one-tap **Log** so you remember who you messaged.

Feed it a Google Maps scrape **or any spreadsheet of your own** — CSV or Excel.
Works for **any niche, in any country**. Real estate in Jayanagar is only the
sample data — see [PRD.md](PRD.md) §2.

---

## Run it

```bash
cd app && npm install && npm run dev        # http://localhost:5173
```

**Drop a file on the page.** Pick the country the numbers are from, drop a CSV
or Excel file, get cards. The file is read in your browser and never uploaded
anywhere. No Python needed for this path.

- A **raw Maps scrape** turns straight into cards — nothing to configure.
- **Any other sheet** gets a quick column-matching step (below), then cards.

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

## Log your outreach

Each card has a **Log** button: mark it **Messaged**, **Called**, **Replied**,
or **Ignored**. A coloured badge stays on the card and a `N of M logged` line
sits under the counter. The log is saved in your browser per deck (keyed to each
lead's stable id), so re-dropping the same file shows the same log. Nothing
leaves the machine.

## The Excel loop (optional)

Use this when you want to fill in `owner_name`, fix a number by hand, or keep a
sheet as the record. Two routes to the same file:

**From the browser** — after dropping a scrape, hit **Download cleaned .xlsx**.

**From the pipeline** —

```bash
pip install pandas openpyxl phonenumbers pyyaml

python pipeline/clean.py --csv "data/google (8).csv"   # raw CSV -> leads.xlsx
#            ... open leads.xlsx, fill owner_name, fix any bad numbers ...
python pipeline/build.py                               # leads.xlsx -> app/public/leads/
```

Once `build.py` has run, the app opens straight on that deck instead of the drop
zone. Re-running `clean.py` **merges on `id`** and never overwrites `owner_name`,
`instagram_handle`, `notes`, or a number you fixed by hand.

`clean.py` and `build.py` are deliberately separate: the human edit happens
between them, so a build can never quietly re-clean over your work.

> **Two cleaners, one set of rules.** The browser and the pipeline each
> implement the same cleaning. That is a liability, so `app/verify_parity.mjs`
> checks them field-for-field on the same CSV and fails if they ever disagree.
> Both read their vocabulary from `config.yaml` (projected to `config.json` by
> `pipeline/emit_config.py`) rather than each keeping their own copy.

## Deploy it

The app is a static site — no backend, no database.

```bash
cd app && npm run build     # -> app/dist/  (~600 KB, drop it on any host)
```

`dist/` works from a domain root *and* from a subpath (`user.github.io/lead-cards/`)
without a rebuild. Netlify, Vercel, GitHub Pages, S3, or any static server.

New leads don't need a rebuild — the data lives in `dist/leads/`, not in the JS
bundle. Re-run the pipeline and copy the shards across.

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
  src/Upload.jsx         the drop zone + country picker + columns guide
  src/Mapper.jsx         the column mapper (your headers -> card fields)
  src/lib/clean.js       the browser cleaner — same rules as clean.py
  src/lib/import.js      spreadsheet parse + auto-guess mapping + row -> card
  src/lib/log.js         the per-lead call log (localStorage)
  src/lib/export.js      cleaned leads -> .xlsx, in the §5 schema
  src/deck.js            fetches one shard at a time
  src/Card.jsx           one lead — number, WhatsApp/Call actions, Log
  src/App.jsx            the slider
  make_sample_sheets.mjs writes data/samples/*.xlsx
  public/config.json     generated from config.yaml
  public/leads/          generated — meta.json + NNNN.json shards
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
