# Data decisions log

Every time sources disagree about card data (issuer, fees, earn rates, bonuses, credits, point
values) or a data source is chosen or rejected, the conflict, the research and the choice are
recorded here. **Rule:** the issuer's own website wins. When the issuer is silent, use the
majority of reputable secondary sources and note it.

Newest entries first. Dates are when the research was done.

---

## 2026-12-12 · open-points added as a source (ODbL)

- **Decision (yours):** use momentmaker/open-points. Code is MIT; data is under the **Open Database License (ODbL) v1.0**.
- **What it adds:**
  - 71 US personal travel cards (business cards are filtered out). Each card's terms are rebuilt from its dated change history, which cites issuer pages and Wayback snapshots.
  - 9 new drafts, mostly airline co-brands: Avianca, LATAM, Qatar, TAP, Etihad, Miles & More.
  - Their issuer, First Electronic Bank, isn't in our catalog yet, so these stay `draft`.
- **Crediting:** "Data: open-points (ODbL)" with a link to the repository (the wording it asks for) appears in:
  - the web and mobile **Data sources & credits** sections (from the database),
  - `README.md`,
  - `THIRD_PARTY_NOTICES.md` and `card-data/ATTRIBUTION.md`.
- **Share-alike (pre-launch legal item):** if our card database is derived from open-points and used publicly, the ODbL requires offering that derived database under the ODbL. The README says so. Make sure legal review confirms how this applies before launch.
- **Cross-check against the three verified cards:** open-points agrees with the issuer pages on fees, foreign fees, earn rates, caps and bonuses, with one exception and some gaps:
  - **Amex Gold minimum spend:** open-points says 100,000 points after **$6,000**. The issuer text you provided and us-credit-card-benefits both say **$8,000**. **Kept $8,000** (issuer page). Amex varies this offer by applicant, which may explain the difference.
  - **Missing from open-points (issuer wins):**
    - Sapphire Preferred: EV charging, vacation homes, Lyft, Peloton.
    - Venture X: vacation rentals and Capital One Entertainment.
  - **Corroborated:** open-points also lists the Bilt cards under Column N.A.

---

## 2026-12-12 · First verified cards (Phase 0, step 11)

Verified against the issuer pages by Steven Rud. Effective dates (`valid_from`) are the
verification date, 2026-12-12: we know the terms were in force that day, not when they started.

### Chase Sapphire Preferred (`chase-sapphire-preferred`)

Source: <https://creditcards.chase.com/rewards-credit-cards/sapphire/preferred>

| Field          | opencard-db                          | us-credit-card-benefits                 | Issuer (chosen)                                                                                                                                                                                             |
| -------------- | ------------------------------------ | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gas stations   | missing                              | 3x                                      | **3x**                                                                                                                                                                                                      |
| EV charging    | missing                              | 3x                                      | **3x**                                                                                                                                                                                                      |
| Vacation homes | missing                              | 3x, but mapped to all travel            | **3x at named brands only** (Airbnb, Vrbo/HomeAway, Vacasa, Plum Guide, Homestay.com) as merchant rules, so other travel stays 2x                                                                           |
| Grocery 3x     | all groceries                        | all groceries ("online only" in a note) | **online groceries only**, excluding Target, Walmart and wholesale clubs. New `online_groceries` category (child of groceries)                                                                              |
| Lyft 5x        | missing                              | reported as merchant-specific           | **5x Lyft merchant rule, ends 2027-09-30** (`valid_to` 2027-10-01)                                                                                                                                          |
| Peloton 5x     | missing                              | reported as merchant-specific           | **5x Peloton merchant rule, ends 2027-12-31.** The terms page's title says "10X or 5X" and its body says 5x; we use **5x**. The $150 minimum purchase and $5,000 offer limit are in the notes, not modelled |
| Hotel credit   | missing                              | $100 per cardmember year                | **$100 per account anniversary year** (matches)                                                                                                                                                             |
| Sign-up bonus  | 75k / $5k / 3 months (July snapshot) | 75k / $5k / 90 days                     | **75,000 after $5,000 in 3 months** (window stored as 90 days plus `conditions.window_months: 3`)                                                                                                           |
| DoorDash promo | missing                              | $10/month to 2029                       | **$10 non-restaurant order each calendar month through 2029-12-31** (matches)                                                                                                                               |

Also from the issuer, kept as notes only:

- FROSCH / Valerie Wilson bookings earn 2x, not 5x.
- The first $100 of Chase Travel hotel purchases each year earns no points.
- Apple TV is a complimentary subscription, not a statement credit.

### American Express Gold (`amex-gold`)

Source: <https://www.americanexpress.com/us/credit-cards/card/gold-card/>

| Field                                            | opencard-db                         | us-credit-card-benefits | Issuer (chosen)                                                                                                                                                                                   |
| ------------------------------------------------ | ----------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Foreign transaction fee                          | **2.7%**                            | none                    | **none (0%)**: the issuer says "no foreign transaction fee"                                                                                                                                       |
| Restaurant cap                                   | none                                | $50k/calendar year      | **4x on up to $50,000 per calendar year, then 1x**                                                                                                                                                |
| Supermarket cap                                  | $25k/calendar year                  | $25k/calendar year      | **4x on up to $25,000 per calendar year, then 1x** (matches)                                                                                                                                      |
| Prepaid hotels via AmexTravel.com                | missing                             | 5x                      | **5x (portal rule, hotels)**                                                                                                                                                                      |
| Flights                                          | 3x as "portal" only                 | 3x                      | **3x as a category rule (airfare)**: the issuer says flights booked directly with airlines _or_ on AmexTravel.com, so it isn't portal-only                                                        |
| Prepaid car rentals / cruises via AmexTravel.com | missing                             | 2x                      | **2x (portal rule, car rental).** We have no cruise category yet; cruises are in the note                                                                                                         |
| Sign-up bonus                                    | 60k / $6k (July snapshot, outdated) | 100k / $8k / 6 months   | **"As high as" 100,000 after $8,000 in 6 months.** Amex shows applicants different amounts, so the eligibility note says the offer can vary                                                       |
| Supermarket definition                           | —                                   | —                       | Superstores, warehouse clubs, convenience stores and specialty food stores don't count (Amex terms; secondary sources agree). Modelled as card exclusions for `superstores` and `wholesale_clubs` |

Credits (issuer and benefits dataset agree):

- Uber Cash, $10 per month.
- Dining credit, $10 per month: Grubhub (incl. Seamless), Buffalo Wild Wings, Five Guys, The Cheesecake Factory and Wonder. Enrollment required.
- Resy, $50 per half calendar year. Enrollment required.
- Dunkin', $7 per month. Enrollment required.

The Hotel Collection $100 credit applies per booking of 2+ nights, not per period, so it isn't modelled as a recurring credit.

### Capital One Venture X (`capital-one-venture-x`)

Source: <https://www.capitalone.com/credit-cards/venture-x/>

| Field                                   | opencard-db          | us-credit-card-benefits  | Issuer (chosen)                                                                                                                                      |
| --------------------------------------- | -------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vacation rentals via Capital One Travel | missing              | 5x                       | **5x (portal rule, new `vacation_rentals` category)**                                                                                                |
| Capital One Entertainment               | missing              | 5x                       | **5x (merchant rule).** The excerpt you pasted didn't show it, but the issuer page lists it                                                          |
| Sign-up bonus                           | 75k / $4k / 3 months | 75k / $4k / 90 days      | **75,000 after $4,000 in 3 months.** Not available if you got a Venture X bonus in the past 48 months                                                |
| Travel credit                           | —                    | $300 per cardmember year | **$300 per account anniversary year**, Capital One Travel only. It expires the day before the next anniversary                                       |
| Anniversary miles                       | —                    | —                        | **10,000 miles each anniversary**: noted in the eligibility notes. It isn't a statement credit, so it isn't modelled as one (Phase 2 fee/value math) |

Fees ($395, no foreign transaction fee) and the 2x base rate matched in every source.

### Modelling limits found while verifying (for Phase 1)

- **Streaming 3x (Sapphire Preferred)** applies to Chase's list of services only. We map it to the
  whole `streaming` category and keep the list in the notes. This needs the merchant catalog.
- **Exclusions are card-wide.** "Online grocery excludes Target and Walmart" and "U.S. supermarkets
  exclude superstores" are stored as card exclusions for `superstores` and `wholesale_clubs`. With
  the engine's semantics (exclusions block category rules), the result is correct for both cards.
- **Minimum purchase and lifetime limits** (Peloton's $150 minimum and $5,000 limit) aren't rule
  fields yet.

---

## 2026-12-12 · Bilt cards' issuer → **Column N.A.**

- **Conflict:** opencard-db lists Column N.A.; us-credit-card-benefits files the cards under "Bilt".
- **Research:**
  - Bilt's offer terms (bilt.com) say the cards are "issued by Column N.A., Member FDIC".
  - The Bilt Card 2.0 launch announcement (Business Wire, 2026-01-14) names Column N.A. as issuer and Cardless as program manager/servicer.
  - The Wells Fargo-issued Bilt Mastercard is discontinued (its draft stays under `wells-fargo-bilt`).
- **Choice:**
  - The `issuer` is **`column` (Column N.A.)**.
  - Bilt is the rewards program (`bilt-rewards`), not an issuer, so the program now has no issuer.
  - The old `bilt` issuer was removed from `issuers.yaml`.
  - Bilt and Cardless pages count as issuer sources for these cards, because they publish the terms.
- **Changed:**
  - `catalog/issuers.yaml` (new `column`: column.com, bilt.com, biltrewards.com, cardless.com).
  - `catalog/programs.yaml`.
  - `mappings/benefits.yaml` (`BILT: column`).
  - `mappings/card-aliases.yaml` (comment).
- **Note:** `carddata seed` adds and updates rows but never deletes them, so a local database seeded earlier still has an unused `bilt` issuer row. It's harmless; `pnpm db:reset --yes` clears it.

---

## 2026-12-12 · Default point values (cents per point)

- **Method:** the **median of three independent published valuation tables**, each read on the publisher's own page:
  - The Points Guy (December 2026 monthly valuations, 2026-12-01)
  - Upgraded Points (December 2026 valuations, 2026-12-02)
  - Frequent Miler (Reasonable Redemption Values, Q4 2026)
- **Why a median:** TPG and Upgraded Points value transfers at aspirational redemptions; Frequent Miler's RRVs are deliberately conservative. The median is less sensitive to one publisher's method, and users can override any value in the app.
- **Cross-check:** a fourth source, us-credit-card-benefits `point-values.json`, is within 0.15 cpp of our value for every program. REVIEW.md shows the comparison.

| Program                 |  TPG |   UP |   FM | **Ours** | Note                                                                                                                                         |
| ----------------------- | ---: | ---: | ---: | -------: | -------------------------------------------------------------------------------------------------------------------------------------------- |
| chase-ur                |  2.1 |  2.0 |  1.5 |  **2.0** |                                                                                                                                              |
| amex-mr                 |  2.0 |  2.2 |  1.5 |  **2.0** |                                                                                                                                              |
| citi-thankyou           | 1.95 |  1.6 |  1.5 |  **1.6** |                                                                                                                                              |
| capital-one-miles       | 1.85 |  1.8 | 1.45 |  **1.8** |                                                                                                                                              |
| bilt-rewards            |  2.2 |  2.0 | 1.55 |  **2.0** |                                                                                                                                              |
| wells-fargo-rewards     |  1.8 |  1.5 |  1.4 |  **1.5** |                                                                                                                                              |
| us-bank-rewards         |  1.6 |    — |  1.5 | **1.55** | Two sources only; many U.S. Bank cards redeem at a fixed 1¢, so this stays `needs_review` and is revisited per card                          |
| boa-points              |    — |  1.0 |  1.0 |  **1.0** | Fixed-value points                                                                                                                           |
| united-mileageplus      |  1.2 |  1.2 |  1.3 |  **1.2** |                                                                                                                                              |
| delta-skymiles          |  1.2 |  1.2 |  1.1 |  **1.2** |                                                                                                                                              |
| aa-aadvantage           | 1.45 |  1.4 |  1.4 |  **1.4** |                                                                                                                                              |
| southwest-rapid-rewards | 1.25 |  1.3 |  1.3 |  **1.3** |                                                                                                                                              |
| alaska-atmos            |  1.6 |  1.6 |  1.5 |  **1.6** |                                                                                                                                              |
| jetblue-trueblue        | 1.35 |  1.3 |  1.3 |  **1.3** |                                                                                                                                              |
| avios                   | 1.35 | 1.25 |  1.1 | **1.25** |                                                                                                                                              |
| marriott-bonvoy         |  0.7 | 0.73 | 0.73 | **0.73** |                                                                                                                                              |
| hilton-honors           |  0.4 | 0.41 | 0.35 |  **0.4** |                                                                                                                                              |
| ihg-one-rewards         | 0.55 | 0.58 | 0.59 | **0.58** |                                                                                                                                              |
| world-of-hyatt          | 1.65 | 1.55 |  1.5 | **1.55** |                                                                                                                                              |
| wyndham-rewards         | 0.55 |  0.9 | 0.57 | **0.57** | Upgraded Points (0.9) is an outlier; the median ignores it                                                                                   |
| cash                    |      |      |      |  **1.0** | By definition                                                                                                                                |
| chase-ur-cash           |      |      |      |  **1.0** | Cash-back Ultimate Rewards (Freedom cards) redeem at 1¢. When pooled with a Sapphire or Ink card, the engine values them as `chase-ur` (2.0) |

**How this answers "the value for each program within a card":**

- A card's points are valued in that card's own program. Examples:
  - Amex Gold earns Membership Rewards (2.0¢).
  - Marriott cards earn Bonvoy (0.73¢).
  - Delta cards earn SkyMiles (1.2¢).
- Transferable programs (UR, MR, ThankYou, Capital One, Bilt, Wells Fargo) can be moved into the airline and hotel programs above. Their published value already assumes typical transfer use.
- Ratio-aware transfer partners (`transfer-partners.yaml`) arrive in Phase 2, with "best use" valuations.

---

## 2026-12-12 · Sign-up bonus data source (replacing credit-card-bonuses-api)

- **Why:** `andenacitelli/credit-card-bonuses-api` is MIT **+ Commons Clause** (no selling), so it stays excluded. It also had only one commit in the last 90 days (last on 2026-12-02).
- **Candidates checked** (license, freshness):

| Repo                               | License                                   | Activity                                                                                      | Verdict                                                                                        |
| ---------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| tiepnv2508/us-credit-card-benefits | MIT                                       | last commit 2026-12-08, ~65 commits in 90 days; bonuses carry an `asOf` date (2026-12-01)     | **Use (already integrated).** Its bonuses matched the issuer pages exactly for all three cards |
| thedavidweng/opencard-db           | CC BY 4.0 (data)                          | 100+ commits in 90 days, but per-card snapshots can be months old (Amex Gold bonus from July) | **Use as secondary** (already integrated)                                                      |
| momentmaker/open-points            | code MIT, **data ODbL 1.0** (share-alike) | very active; dated bonus and fee history with Wayback sources                                 | **Enabled 2026-12-12** at your request (see the open-points entry above)                       |
| rsachoc/credit-card-bonuses        | no license                                | last updated 2023                                                                             | Rejected (no license, stale)                                                                   |
| lalit10/card-data                  | —                                         | stale since October                                                                           | Rejected (stale)                                                                               |
| Jameslovecs/cardwise               | —                                         | an app, not a dataset                                                                         | Not applicable                                                                                 |

- **Choice:** sign-up bonus drafts come from **us-credit-card-benefits** (primary) and **opencard-db** (secondary). Both are already fetched, licensed and credited. Every published bonus is verified on the issuer page, as for all fields.
- credit-card-bonuses-api stays **excluded**, and no code path reads it.
