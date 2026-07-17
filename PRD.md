# PRD — Lead Card Slider

**Status:** Draft, awaiting go-ahead. Nothing is built yet.
**Owner:** ashra
**Last updated:** 2026-07-17

---

## 1. What this is

We scrape businesses from Google Maps (and later Instagram) by hand. The scraper
dumps a CSV with machine-generated column names (`qBF1Pd`, `W4Efsd 3`) and a lot of
noise. That raw dump is unusable as-is.

This project does two things:

1. **Clean the scrape into one canonical Excel sheet** with human-readable columns —
   this sheet is the single source of truth, and it's the thing a human edits by hand.
2. **Build a React web app** — a card slider on top of that sheet. One lead per card,
   big readable text, WhatsApp number front and centre, left/right arrows to move
   through the deck. 50 leads scraped → 50 cards.

The card is a **calling aid**: someone looks at the card, taps WhatsApp, and talks to
the lead. Everything on the card exists to support that one action. Anything that
doesn't help make the call doesn't go on the card.

## 2. This is a general-purpose tool — not a real-estate tool

**The most important constraint in this document.**

The tool must work for **any niche, anywhere in the world**. Real estate is a *dummy
dataset*. Dentists in Berlin, gyms in São Paulo, salons in Dubai, plumbers in
Manchester — all must flow through unchanged. The sample file
(`google (8).csv`, Jayanagar real-estate agents) exists only to test against real
messy data. Nothing about it is special.

Concretely, this means:

- **No hardcoded country.** No `+91`, no India-specific phone logic, no assumption
  about number length or mobile prefixes. Phone handling is library-driven and
  region-parameterised (§6).
- **No hardcoded niche.** Nothing in the code knows what a "Real estate agency" is.
  Category is a passthrough string, rendered as-is. Never branched on, never validated
  against a list, never used to filter.
- **No filtering.** Every scraped row becomes a card. The sample contains jewellery
  stores, a lawyer, coworking spaces and a gold buyer alongside the agents — the app
  does not care. Deciding what to scrape is the scraper's job, upstream of us. This
  tool's job is to render whatever it's handed.
- **No language or script assumption.** Business names will arrive in Arabic,
  Japanese, Cyrillic, Thai. The UI must render them correctly, including
  right-to-left (§7.4).
- **Config, not code.** Anything region-specific lives in `config.yaml` (§8.1). A new
  country or niche must require editing config at most — never touching source.

**Test for any decision in this project:** *"Would this still be right for a taco
truck in Mexico City?"* If no, it's wrong.

## 3. Goals / Non-goals

**Goals**

- Turn a raw Maps scrape into a clean Excel sheet in one command, repeatably.
- Show N leads as N cards, navigable with arrows, readable from arm's length.
- Tapping the WhatsApp number opens a WhatsApp chat with that lead — zero typing.
- A non-technical person can open the Excel, fix a name, re-run, and see it on the card.
- Swapping in a scrape from a different niche/country requires no code change.

**Non-goals (v1)**

- Automating the scrape itself. Scraping stays manual.
- A backend, a database, login, or multi-user anything.
- Editing leads inside the UI. Excel is the only place data is edited.
- Tracking call outcomes / CRM features.
- Instagram data. The schema reserves space for it (§5), but v1 ships Maps-only.
- Translating or transliterating content. We render source text faithfully, as-is.

---

## 4. Input: the raw scrape

Reference file: `google (8).csv` — 100 rows. Google Maps' DOM class names become
column headers, so these names are stable across scrapes *of Maps* regardless of
niche or country.

| Raw column | Meaning |
|---|---|
| `hfpxzc href` | Google Maps place URL |
| `qBF1Pd` | Business name |
| `MW4etd` | Rating (e.g. `4.8`) |
| `UY7F9` | Review count, parenthesised (e.g. `(29)`, `(7,648)`) |
| `W4Efsd` | Category (e.g. `Real estate agency`, `Jewelry store`) |
| `W4Efsd 2`–`W4Efsd 6` | **Unstable.** Some mix of separator dot, address, open status, hours, phone |
| `Cw1rxd`, `Cw1rxd 2` | Icon glyph — junk |
| `R8c4Qb`, `R8c4Qb 2` | Button label (`Website` / `Directions`) — junk |
| `Jn12ke src` | Photo URL, usually the grey default avatar |
| `ah5Ghc` | A one-line review snippet |
| `lcr4fd href` | Website URL |

### 4.1 Four data problems we must handle

Real, present in the sample, and each one silently corrupts output if ignored.

**(a) Column shifting.** `W4Efsd 2`–`6` do not hold fixed fields. The scraper emits
whatever chips the listing had, so fields slide left when a chip is missing:

- *Bhurani Real Estate* — address in `W4Efsd 3`.
- *Orian Estates* — address in `W4Efsd 6`.
- *Oraiyan Groups* — address in `W4Efsd 6`, and `W4Efsd 3` is a bare `·`.

> **Corrected during the build.** An earlier draft said the phone shifts too, and put
> it in `W4Efsd 6`. It does not: the phone is in its own column, `UsdlK`, in all 100
> rows. Only the address, status and hours chips slide. The shape-based rule below was
> written for a wrong belief about *which* field moves and handles the real one anyway
> — which is the argument for classifying by shape rather than trusting any column map,
> including this corrected one.

→ **Do not map these by position.** Scan all five columns and classify each cell by
shape, in this order (first match wins, each cell consumed once):

1. `·` alone, or empty → discard.
2. Parses as a phone number for the configured region (§6) → phone.
3. Matches the open-status vocabulary from config (§8.1) → status. *This list is
   language-dependent — it lives in config, not code.*
4. Contains a time-of-day pattern → hours.
5. Whatever remains → address (longest remaining cell wins if two survive).

**(b) Mojibake — not actually present in the sample.**

> **Corrected during the build.** This defect was written from `Â·` and `â¯` seen in a
> pasted copy of the CSV. The file on disk is **clean UTF-8**: the bytes are `C2 B7`
> (a correct `·`), and the double-encoded signature `C3 82 C2 B7` occurs **zero**
> times. The corruption was in how the paste was rendered, not in the data.
>
> This matters more than a footnote. Applying the repair unconditionally, as the
> original wording implied, would have **corrupted the clean file** — `·` would have
> been mangled on every row. The repair stays, but strictly **guarded**: read as UTF-8
> explicitly, and only run `s.encode('latin-1').decode('utf-8')` on text that actually
> carries the signature. Real scrapes do arrive corrupted, and it costs nothing to
> survive one — but the guard, not the repair, is the load-bearing part.

**(c) Ad links in the website column.** Some rows have a
`google.com/aclk?...&adurl` tracking URL instead of a real site
(*Prestige Greenmoor*, *Novel Business Park*). → Any URL whose host is
`google.com` / `googleadservices.com` / `googleusercontent.com` is **not a website**.
Drop it, leave the field blank.

**(d) Missing / unusable phones.** Some rows have no phone (*Value Venture*,
*Victory Properties*). Others have a landline or a tollfree number — those exist but
WhatsApp will not work on them. → See §6.

**(e) `ah5Ghc` is not always a review.** *Found during the build — this defect was not
in the original draft.* The column holds two unrelated things: a quoted customer review
(`"Extremely reliable and professional."`) and a bare Maps attribute chip
(`On-site services`, `Online appointments`, `In-store shopping`). **28 of the 64
non-empty cells in the sample are not reviews.**

The card renders this field as an italic quote, so passing an attribute through makes
the UI tell a caller that a business *said* "On-site services" — the app asserting
something false about a real person's business, moments before someone rings them.

→ Only the quote mark separates the two. Text starting with `"` is a review and reaches
the card; everything else is an attribute and is dropped. Attributes appear nowhere in
§7.1, so dropping them loses nothing the card was going to show.

---

## 5. The Excel sheet (source of truth)

**File:** `leads.xlsx`, one sheet named `leads`. One row per lead.
Header row is exactly this, in this order. Nothing is renamed or reordered later.

| # | Column | Filled by | Notes |
|---|---|---|---|
| 1 | `id` | script | Stable slug from business name. Unicode-safe: non-Latin names are transliterated where possible, else hashed — an Arabic name must still yield a usable, stable id. Never changes; it's React's key and the merge key. |
| 2 | `business_name` | script | From `qBF1Pd`. Verbatim, any script. |
| 3 | `owner_name` | **human** | Owner's given name. Script pre-fills only in the narrow case of §5.1. Usually blank. |
| 4 | `whatsapp_number` | script + **human** | E.164, e.g. `+917019438212`, `+14155552671`. See §6. |
| 5 | `whatsapp_ok` | script | `TRUE` / `FALSE`. Whether WhatsApp can work on this number. See §6. |
| 6 | `phone_raw` | script | Original string, e.g. `070194 38212`. Kept so a human can audit a bad parse. |
| 7 | `phone_region` | script | ISO country code the number resolved to, e.g. `IN`, `AE`. Lets a human spot a wrong-region parse. |
| 8 | `domain` | script | Hostname only — no scheme, no `www.`, no path. `bhurani.in`. IDN domains shown in Unicode, not punycode. This is what the card shows. |
| 9 | `website_url` | script | Full URL for the link target. Blank if the source was an ad link. |
| 10 | `category` | script | From `W4Efsd`. Passthrough. Never interpreted. |
| 11 | `address` | script | Recovered per §4.1(a). |
| 12 | `rating` | script | Number, or blank. |
| 13 | `review_count` | script | Integer — `(7,648)` → `7648`. Locale-aware: `(7.648)` in a German scrape is also `7648`. |
| 14 | `review_snippet` | script | From `ah5Ghc`, quotes stripped, single line. |
| 15 | `maps_url` | script | From `hfpxzc href`. |
| 16 | `instagram_handle` | **human** | Reserved for the Insta pass. Blank in v1. |
| 17 | `notes` | **human** | Free text. Never rendered on the card. |

**Rule:** the script never overwrites a non-empty human column (`owner_name`,
`instagram_handle`, `notes`, and a human-edited `whatsapp_number`). Re-running the
cleaner on new scrape data must merge on `id`, not clobber. Non-negotiable —
somebody's manual work is in those cells.

### 5.1 owner_name pre-fill

Personal-name detection **does not generalise across cultures**, so we barely attempt
it. Pre-fill only when config supplies a `person_name_hints` rule for the active
region *and* the business name matches it confidently (e.g. `K. Bagegowda` →
`Bagegowda`). Default config: **empty — no pre-fill at all**, blank for every row.

The card simply omits the name line when blank. **When unsure, leave it blank.** A
wrong first name on a sales call is worse than no first name, and a Western
first/last-name assumption is actively wrong in much of the world.

---

## 6. Phone / WhatsApp rules — international by construction

The scrape gives one phone per business. **That number is the WhatsApp number** — we
do not source it separately.

**Do not hand-roll this.** Use Google's libphonenumber
(`phonenumbers` in Python, `libphonenumber-js` in JS). It already encodes every
country's numbering plan, and it is the only reason this tool works outside one country.

Parsing:
1. Repair mojibake and strip formatting characters.
2. Parse with `default_region` from config (§8.1) — the country the scrape came from.
   A number already in international form (`+971…`) overrides the default region.
3. Reject if the library says the number is invalid for its region.
4. Store as **E.164** in `whatsapp_number`; store the resolved region in `phone_region`.

`whatsapp_ok = TRUE` only when the number is valid **and** its libphonenumber type is
`MOBILE` or `FIXED_LINE_OR_MOBILE`. It is `FALSE` for `FIXED_LINE`, `TOLL_FREE`,
`PREMIUM_RATE`, `VOIP`, `UNKNOWN`, or an unparseable/absent number.

`FIXED_LINE_OR_MOBILE` counts as OK because in several countries (notably the US) the
plan genuinely cannot distinguish the two — defaulting those to `FALSE` would blank
out most of a US scrape.

> This replaces the earlier India-only rule ("mobile starts with 6/7/8/9"). That rule
> is correct for India and wrong everywhere else — exactly the class of assumption §2 bans.

On the card:
- `whatsapp_ok = TRUE` → number is the big tappable element, opens `https://wa.me/<E.164 without the +>`.
- `whatsapp_ok = FALSE` but a number exists → show it big, as a `tel:` link, with a
  quiet "call only" label. Never render a dead wa.me link.
- No number → the card says so plainly. It still appears in the deck; it's a lead that
  needs a phone found.

Display formatting uses libphonenumber's `INTERNATIONAL` format, so an Indian number
reads `+91 70194 38212` and a US one reads `+1 415-555-2671` — each grouped the way
its own country groups it. The stored value stays E.164.

---

## 7. The card slider (React web app)

**Stack:** Vite + React, browser-only. The cleaned Excel is converted to `leads.json`
at build time and imported. No backend, no fetch, no upload UI.

### 7.1 One card shows

Visual priority order, biggest first:

1. **WhatsApp number** — the largest thing on the card. Tap → WhatsApp.
2. **Domain** (`bhurani.in`) — second largest. Tap → site in a new tab. No website →
   line omitted entirely, not shown empty.
3. **Business name.**
4. **Owner name** — only if `owner_name` is non-empty. Never a placeholder.
5. **Supporting line:** category · rating ★ · review count.
6. **Address**, small, max two lines, ellipsised.
7. **Review snippet**, small and italic, one line, ellipsised. Omitted if blank.
8. **Maps link**, small, corner.

Nothing on the card is a raw dump. If a field is blank, its line disappears — the
layout must not leave a hole or print "N/A".

### 7.2 Slider behaviour

- One card centred at a time. Left and right arrow buttons flanking it.
- Position indicator: `12 / 50` — and the number is an input you can type into to jump.
  *Added during the build.* Once the deck is unbounded, arrows alone stop being
  navigation: nobody reaches lead 3,200 of 5,000 by pressing → three thousand times.
- Keyboard: `←` / `→` move. Arrows are real `<button>`s and focusable.
- Swipe left/right on touch.
- The deck **does not wrap.** At card 1 the left arrow is disabled; at the last card
  the right arrow is disabled. Wrapping makes people lose their place in a call list.
- Order is scrape order, unchanged. No sorting, no grouping, no filtering (§2).

### 7.3 Design

The bar is: this should look like a product someone pays for, not a scraper's output
with CSS on it. Premium here comes from restraint and craft — one confident type
scale, real spacing discipline, motion that feels physical — not from gradients,
glass, and glow. Every effect has to earn its place; if it reads as decoration, it's cut.

**Canvas.** Near-black background (`#0B0B0F`), not pure black — pure black kills depth
and makes shadows impossible. A single card floats centred on it. One very soft, very
large radial wash behind the card, barely perceptible, so the card sits *in* a space
rather than on a flat void. No pattern, no noise texture, no mesh gradient.

**The card.** Slightly lifted surface (`#15151C`), 20px radius, 1px hairline border at
~8% white. Shadow is layered — a tight dark one for contact plus a wide diffuse one
for lift — never a single blurry drop shadow. Fixed height across all cards, so the
deck doesn't jump as content varies; the layout absorbs missing fields (§7.1) by
distributing space, not by resizing the card.

**Type.** One family, two roles, with the WhatsApp number in **tabular figures** —
digits must not jitter as cards change, and this is the single most noticeable
cheap-vs-premium tell in a number-led UI. Scale is deliberately extreme: the number is
huge and tight (~-0.02em tracking), the domain is clearly second, everything below
drops to small at ~60–70% opacity. Three levels of hierarchy, no more. Uppercase
micro-labels with wide tracking for the supporting line only — never for content, and
never for `business_name` (uppercasing mangles non-Latin scripts).

**Colour.** Canvas is neutral greys; content is white at varying opacity. Exactly
**one** accent — WhatsApp green (`#25D366`) — on the WhatsApp affordance and nowhere
else. That's what makes it read as the action. Rating stars are a muted amber,
deliberately low-key so they never compete. No second accent, no category
colour-coding (there is no category list to colour — §2).

**Motion.** Card transitions use a spring, not a linear ease — the outgoing card
slides and fades, the incoming one arrives with a slight overshoot settling into
place. ~250–300ms. Arrow buttons have a real pressed state. Swipe is
gesture-following: the card tracks the finger 1:1 and releases with velocity; it does
not wait for touch-end to animate. Everything respects `prefers-reduced-motion` —
transitions become instant cross-fades.

**States, not error screens.** `whatsapp_ok = FALSE` gets the number in white instead
of green with a small "call only" micro-label — muted, factual, no red, no warning
icon. It's a property of the lead, not a failure. A missing field removes its line
cleanly. Nothing ever renders "N/A", "null", "undefined", or an empty box.

**Touch and focus.** Every interactive target ≥ 44px. Focus rings are visible and
styled, not `outline: none` — arrows and links keyboard-reachable in a sane order.

**Responsive.** Desktop: card centred, arrows flanking with breathing room.
Phone: card near-full-width, arrows below, thumb-reachable, swipe primary.

**Explicitly banned:** frosted glass / backdrop-blur panels, neon glows, animated
gradient backgrounds, more than one accent colour, drop shadows on text, icon fonts,
and any transition longer than 400ms. These read as 2021 template, not premium.

### 7.4 Internationalisation of the UI

Follows directly from §2 — the app will be handed non-English data.

- **Font stack must cover non-Latin scripts.** Inter (or system UI) first, with
  fallbacks that render Arabic, CJK, Devanagari, Cyrillic and Thai. A tofu box (`□`)
  in a business name is a bug, not a data issue.
- **RTL.** If `business_name` / `address` is detected as an RTL script, that element
  gets `dir="rtl"`. The *chrome* stays LTR — arrows keep meaning "previous/next in the
  deck", they do not flip. Only text direction changes.
- **Long names must not break the card.** German compounds and long transliterations
  are normal. Names wrap to a max of two lines then ellipsise; the card height is
  fixed (§7.3) regardless.
- **Numbers are locale-formatted** for display (`review_count` → `7,648` / `7.648`),
  while the stored value stays a plain integer.
- The phone number itself is always shown LTR, even inside an RTL card — a
  bidirectional-isolation wrapper prevents the `+` from jumping to the wrong end.
  (This is a classic RTL bug and worth getting right the first time.)

---

## 8. Pipeline

```
raw scrape CSV  →  [clean.py]  →  leads.xlsx  →  [human edits owner_name, fixes numbers]
                                      ↓
                                 [build.py]  →  app/public/leads/  →  React web app
                                                  meta.json
                                                  0000.json, 0001.json, …
```

**The deck is sharded, and the deck size is unbounded.** *Revised during the build,
after "infinite leads, not 100" was raised.* A single `leads.json` imported into the
bundle would tie start-up time, memory and rebuild time to the size of the scrape.
Instead `build.py` writes fixed-size shards (250 leads each) that the app fetches on
demand, and the data stays out of the JS bundle entirely — so new leads need no
rebuild at all.

Measured on a 20,000-lead deck: **first card in 333 ms**, **158 KB fetched** out of
12.7 MB of data, **jump from card 1 to card 20,000 in 43 ms**, **exactly one card in
the DOM**, 16 MB heap. The cost of a card turn does not scale with the deck.

- `clean.py` — parses the raw CSV per §4.1, writes/merges `leads.xlsx` per §5.
  Re-runnable. Merges on `id`. Prints a summary: rows in, rows written, how many
  `whatsapp_ok = FALSE`, how many missing a domain, how many rows resolved to a region
  other than `default_region` (a spike there means the region config is wrong).
- `build.py` — reads `leads.xlsx`, emits the shards above. Fails loudly on a malformed
  sheet rather than shipping a broken card: a missing column, a blank or duplicate
  `id`, or a `wa.me` link on a number flagged unusable all stop the build.

Two steps stay separate on purpose: the human edit happens *between* them, and
`clean.py` must never run as a side effect of a build.

### 8.1 config.yaml

Everything region- or scrape-specific lives here. **Adding a country or a niche must
not touch source code** (§2).

```yaml
default_region: IN          # ISO 3166-1 alpha-2. The country the scrape came from.
scrape_language: en         # The UI language Maps was scraped in.

# Language-dependent vocabulary used to classify the shifting W4Efsd columns (§4.1a).
# Scraped Maps in another language? Add that language's terms here — not in the code.
open_status_terms:
  en: ["Open", "Closed", "Open 24 hours", "Opens soon", "Open now", "Temporarily closed"]

# Hosts that are never a real website (§4.1c).
ad_link_hosts: ["google.com", "googleadservices.com", "googleusercontent.com"]

# Optional, per-region, off by default (§5.1). Empty = never pre-fill owner_name.
person_name_hints: {}
```

---

## 9. Acceptance criteria

**Data — against the 100-row sample**

1. `clean.py` produces `leads.xlsx` with the exact 17 columns of §5, in order.
2. Address and phone are correct for all three shift cases in §4.1(a) — Bhurani,
   Orian Estates, Oraiyan Groups.
3. No cell in the output contains `Â`, `â`, or `¯`.
4. Prestige Greenmoor and Novel Business Park have **blank** `domain` and
   `website_url` — the ad link is gone.
5. `Raj Diamonds` (`080 2244 5570`) → `whatsapp_ok = FALSE` (fixed line).
   `Aadhar Housing Finance` (`1800 268 4040`) → `whatsapp_ok = FALSE` (tollfree).
   `Top Real estate agency` (`070194 38212`) → `+917019438212`, `whatsapp_ok = TRUE`.
6. `Oraiyan Groups` → `review_count = 7648` as an integer.
7. Editing `owner_name` in the Excel and re-running `clean.py` does **not** wipe it.
8. All 100 rows produce cards, including the jewellery stores, the lawyer and the
   coworking spaces. Nothing is filtered out.
8c. *(added)* `review_snippet` holds only quoted reviews. The 28 attribute chips —
   `On-site services` and friends — are dropped, and no card renders one as a quote.

**Generality — the §2 tests. These are the ones that matter.**

9. `grep` the source for `+91`, `91`, `India`, `IN`, `Real estate`, or any category
   string → **zero hits outside `config.yaml` and test fixtures.**
10. A US number (`(415) 555-2671`, `default_region: US`) → `+14155552671`,
    `whatsapp_ok = TRUE`, displayed `+1 415-555-2671`.
11. A UK landline (`020 7946 0958`, `default_region: GB`) → `whatsapp_ok = FALSE`.
12. A UAE mobile (`050 123 4567`, `default_region: AE`) → `+971501234567`, OK, shown
    grouped the UAE way.
13. Changing `default_region` in config and re-running requires **no** code edit and
    parses that country's numbers correctly.
14. A row with an Arabic business name renders readably, RTL, with no tofu, and its
    phone number still reads `+971…` left-to-right.
15. A row whose category is `Taco restaurant` renders identically in structure to a
    real-estate row. Nothing branches on category.

**UI**

16. The app renders one card per row; arrows move through them; `1 / N` is accurate.
17. A card with no website shows no domain line and no empty gap.
18. Clicking a `whatsapp_ok = TRUE` number opens `wa.me/…` with the right number.
19. Arrows are disabled at the two ends, not wrapping.
20. Card height is identical across all cards — no layout jump, including on rows with
    no website, no snippet and no owner name.
21. Digits do not shift horizontally between cards (tabular figures).
22. Green appears only on the WhatsApp affordance — nowhere else.
23. With `prefers-reduced-motion: reduce`, no card slides; transitions are instant.
24. Every interactive element is keyboard-reachable with a visible focus ring.
20b. *(added)* No card clips its own content at the fixed height. Overflow is hidden,
    so shrinking the card to kill dead space would otherwise fail silently.

**Scale — the deck is unbounded** *(added)*

25. A 20,000-lead deck opens in under a second, fetches only the shard it needs, keeps
    exactly one card in the DOM, and jumps end-to-end in well under a second.
26. `build.py` shards any deck size; no rebuild is needed to add leads.

---

## 10. Open questions

- **Instagram pass** — what fields does the Insta scrape give, and does it merge on
  `instagram_handle` or on a fresh raw file? Deferred to v2; the column is reserved.
- **Multi-region scrapes** — v1 assumes one `default_region` per scrape run, which is
  true for a single Maps search. If a future scrape spans countries in one file, we'd
  need a per-row region hint. Not built now; `phone_region` in the sheet is the seam
  where it would go.
- **`leads.xlsx` per niche** — one sheet overwritten per run, or one file per
  scrape (`leads-dentists-berlin.xlsx`)? Leaning per-file, since the merge-on-`id`
  rule (§5) only makes sense within one niche+region.
