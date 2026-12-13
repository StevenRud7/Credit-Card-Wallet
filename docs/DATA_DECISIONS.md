# Data decisions log

Every time sources disagree about card data (issuer, fees, earn rates, bonuses, credits, point
values) or a data source is chosen or rejected, the conflict, the research and the choice are
recorded here. **Rule:** the issuer's own website wins. When the issuer is silent, use the
majority of reputable secondary sources and note it.

Newest entries first. Dates are when the research was done.

---

## 2026-12-13 · Spending from before a card was verified (Phase 1, step 11)

- **Problem found while tracking a month end to end:** catalog rows start on the day we verified them (2026-12-12), so purchases logged from before then matched no earn rule and earned $0.
- **Choice:** the engine loader treats a card's **first verified terms** as also in effect before that date. Later changes keep their real effective dates, and the stored data and its provenance are unchanged.
- **Trade-off:** if an issuer changed terms shortly before our first verification, earlier purchases use the newer terms. The dashboard says so in its footnote.
- **Rejected:** rewriting `valid_from` in the data (it would misstate when we verified), and earning $0 before verification (it makes logging past spending useless).

---

## 2026-12-13 · Researching the terms that weren't modelled (between steps 7 and 8)

Each open item was researched on the issuer's own pages where they load (Chase, Capital One, Bilt and its card offer terms PDF dated 2026-10-27). Results:

| Item                                                                                                    | Research                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Outcome                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Bilt Obsidian grocery cap**                                                                           | Bilt page and offer terms: 3x on grocery (Mastercard grocery/supermarket MCCs) "up to $25,000 in combined grocery purchases … per calendar year", then 1x. Dining is uncapped.                                                                                                                                                                                                                                                                                                                                                                                                                    | **Modelled.** A choice rule can now name a category: 3x dining (uncapped) and 3x grocery with a `grocery-25k` calendar-year cap. Each applies only when it is your pick.                                                                                                                                                                            |
| **Bilt housing tiers** (Blue and Obsidian)                                                              | Offer terms: the **Housing-only option is the default**. Each billing cycle, Everyday Spend (all eligible purchases, excluding housing payments) as a % of the housing payment sets the rate: 25% 0.5x, 50% 0.75x, 75% 1x, 100%+ 1.25x. Below 25% earns no multiplier, but there is a 250-point floor per billing cycle. The Flexible Bilt Cash option (4% Bilt Cash; $30 unlocks 1,000 points) is a legacy election for accounts opened before 2027-01-01.                                                                                                                                       | **Modelled** as `ratio_tiers` (was a flat 1x). Billing cycles are treated as calendar months, because we don't store statement dates. A what-if counts the purchase as the housing amount. **Not modelled:** the 250-point floor and the Bilt Cash option, both noted on the rule.                                                                  |
| **Bilt partner restaurants**                                                                            | Bilt page: "up to 6X" on Obsidian ("up to 4X" Blue). Bonus points stack on the card's rate, but the amount "varies by restaurant and is shown in the Bilt app".                                                                                                                                                                                                                                                                                                                                                                                                                                   | **Not modellable.** No public partner list or fixed rate exists.                                                                                                                                                                                                                                                                                    |
| **Citi Custom Cash**                                                                                    | Citi's page is now a "no longer accepting applications" stub (2026-05-28; existing cardmembers unaffected). There is no terms page, and the web archive isn't reachable from here.                                                                                                                                                                                                                                                                                                                                                                                                                | **Engine support added**: `change_frequency: automatic` means the top eligible category on the card each cycle gets the choice rate (golden scenario `auto_top_and_lifetime_cap`). The card **stays unverified**: the eligible-category list and current terms can't be read from Citi. A cardmember agreement or statement would let us verify it. |
| **Peloton $5,000 limit** (Sapphire Preferred 5x, Reserve 10x)                                           | Chase: "$5,000 total purchase limit for the offer".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | **Modelled** with a new `lifetime` cap period: one bucket for the account's life. The offer's end date (2027-12-31) ends it. Then 1x.                                                                                                                                                                                                               |
| **Spend-unlocked credits**                                                                              | Chase Sapphire Reserve: "$75,000 each calendar year" unlocks a $250 Shops at Chase credit and a $500 Southwest Chase Travel credit, available "for the remainder of the year … and through the following calendar year". It also unlocks Southwest A-List, IHG Diamond and Hyatt Explorist status. United Explorer: "$100 United® travel credit … after you spend $10,000 … within a calendar year" (as TravelBank cash). Delta Gold: Amex's page renders by script; Delta's own card page says "$200 Delta Flight Credit … after you spend $10,000 in purchases on the Card in a calendar year". | **Modelled** as credits with `unlock_spend_cents`. They're excluded from the "up to $X a year in credits" total. The statuses are in the Reserve credit's notes.                                                                                                                                                                                    |
| **Free-night awards** (Marriott anniversary night up to 35k points; Hilton Surpass night after $15,000) | Chase confirms the Marriott anniversary award (up to 35,000 points, expires after 12 months). Amex's Surpass page renders by script.                                                                                                                                                                                                                                                                                                                                                                                                                                                              | **Deferred to Phase 2** (annual-fee "is it worth it" checks). They're hotel awards valued in points, not cash credits, and the Surpass terms can't be read.                                                                                                                                                                                         |
| **Marriott cap year**                                                                                   | Already researched: account opening to the first December statement, then 12 billing cycles.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | **Kept as a calendar year**, the closest fit without statement dates.                                                                                                                                                                                                                                                                               |
| **Venture / Venture X Global Entry**                                                                    | Capital One's additional benefit terms (updated 2026-06-01): "one statement credit per account every 4 years … up to $120". Global Entry or TSA PreCheck only; NEXUS isn't mentioned.                                                                                                                                                                                                                                                                                                                                                                                                             | **Confirmed from the issuer** (no longer "from datasets"). The terms page was added as a source, and NEXUS was removed from Venture's hints.                                                                                                                                                                                                        |
| **Amex Platinum 2x prepaid car rentals / cruises**                                                      | Amex's Platinum page lists only 5x flights and 5x prepaid hotels; its travel-benefits pages fail to load. Secondary sources disagree.                                                                                                                                                                                                                                                                                                                                                                                                                                                             | **Still not modelled**, flagged for re-verification.                                                                                                                                                                                                                                                                                                |
| **United Explorer extras found while checking**                                                         | Chase also lists a $100 credit after seven United purchases of $100+ per anniversary year, and a 10,000-mile award discount after $20,000 per calendar year.                                                                                                                                                                                                                                                                                                                                                                                                                                      | **Not modelled** (count-based or not cash). Noted here.                                                                                                                                                                                                                                                                                             |

Same-day corrections of the 2026-12-12 verifications (no terms changed, only how they're modelled), logged in `changelog.yaml`. `carddata seed` now also removes rows dated on the verification day that a correction dropped (the old uncapped Obsidian choice rule).

---

## 2026-12-13 · Engine gaps closed for two verified cards (Phase 1, step 7)

- **Sapphire Preferred and Reserve, Peloton:** the "purchases over $150" condition is now modelled (`min_transaction_cents: 15001`). The $5,000 total limit still isn't.
- **Bank of America Customized Cash:** a 6% choice rule limited to the first 12 months after account opening (`intro_months: 12`) sits next to the ongoing 3%. Both share the $2,500 quarterly cap with grocery and wholesale clubs, and the engine picks the 6% while it applies.
- Both were same-day corrections of the 2026-12-12 verification (no terms changed). They're logged in `changelog.yaml`.

---

## 2026-12-12 · Card batch 2: 17 more verified cards (Phase 1, between steps 4 and 5)

Researched on each issuer's own page (or the issuer's terms page / cardmember agreement when the product page renders by script), cross-checked against all three datasets, verified by Steven Rud. **25 cards are now verified.** Effective dates are the verification date.

### Not verified: Citi Custom Cash (closed to new applicants)

- Citi's page: "Citi is no longer accepting applications for the Citi Custom Cash® Card product as of May 28, 2026. Existing cardmembers are not impacted."
- opencard-db says "discontinued", which overstates it: existing cards still work.
- **Deferred.** The issuer page no longer shows the terms, and its "5% on your top eligible category each billing cycle" needs an automatic-top-category rule type the engine doesn't have yet. The draft stays unverified.

### Per-card discrepancies and choices

| Card                           | Field                                                               | Datasets                                              | Issuer / research (chosen)                                                                                                                                                                                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sapphire Reserve               | Limited-time rates                                                  | missing in opencard-db and open-points                | **5x Lyft through 2027-09-30, 10x Peloton (over $150, up to $5,000) through 2027-12-31**                                                                                                                                                                                                                  |
| Sapphire Reserve               | "Select hotels" $250 credit                                         | us-credit-card-benefits                               | **Not on the issuer page** (it ended 2026-12-31): omitted                                                                                                                                                                                                                                                 |
| Sapphire Reserve               | $75,000-spend unlocks ($250 Shops at Chase, $500 Southwest, status) | benefits                                              | **Not modelled**: they depend on annual spend                                                                                                                                                                                                                                                             |
| Freedom Unlimited              | Program                                                             | opencard: Ultimate Rewards; open-points: cash-back UR | **Cash-back UR (`chase-ur-cash`), pooled into Ultimate Rewards with a Sapphire Preferred or Reserve** (like Freedom Flex)                                                                                                                                                                                 |
| Freedom Unlimited              | Foreign fee                                                         | opencard 3%; open-points unknown                      | **3%** (Chase pricing page, accurate as of 2026-09-22). Unlike Freedom Flex, it still has one                                                                                                                                                                                                             |
| United Explorer                | Welcome offer                                                       | opencard 60k (July); others 70k                       | **70,000 after $3,000 in 3 months**, plus 10,000 for an authorized user (noted). The page headline says "up to 60,000" with 80,000 struck through, which contradicts its own terms                                                                                                                        |
| United Explorer                | United rate                                                         | opencard 9x on flights                                | **3x on all United purchases from the card.** The other 6x are MileagePlus member miles from United, not the card                                                                                                                                                                                         |
| Marriott Boundless             | Welcome offer                                                       | 125,000 points (all three)                            | **3 Free Night Awards (each up to 50,000 points).** Modelled at their maximum, 150,000 points, with a note                                                                                                                                                                                                |
| Marriott Boundless             | 3x cap period                                                       | opencard: cardmember year; others: calendar year      | **The "year" runs from account opening to the first December statement, then 12 billing cycles.** Modelled as a calendar year (closest), with 2x after the $6,000 cap                                                                                                                                     |
| Marriott Boundless             | Anniversary free night (35k), elite night credits                   | —                                                     | **Not modelled as credits** (not cash): Phase 2 fee checks                                                                                                                                                                                                                                                |
| Venture / Quicksilver          | 5x through Capital One Travel                                       | hotels + rental cars                                  | **Hotels, vacation rentals and rental cars**, plus 5x Capital One Entertainment (merchant). The issuer page names the cards "Venture Rewards" and "Quicksilver Rewards"                                                                                                                                   |
| Venture                        | Global Entry frequency                                              | datasets: every 4 years                               | Issuer page states the $120 credit but not its frequency; **every 4 years from the datasets**, noted                                                                                                                                                                                                      |
| Quicksilver                    | Duplicate record                                                    | opencard has two records                              | `capital-one-quicksilver` verified; `capital-one-quicksilver-cash-rewards` stays a flagged duplicate draft                                                                                                                                                                                                |
| Double Cash                    | Program                                                             | open-points: ThankYou                                 | **Cash (ThankYou points redeemed at 1¢), pooled into ThankYou when you also hold a Strata Premier**                                                                                                                                                                                                       |
| Double Cash                    | Welcome offer and foreign fee                                       | benefits $200 / $1,500 / 6 months; foreign fee 3%     | The issuer page fills both in by script. **$200 after $1,500 in 6 months** (majority of December sources; one says $750 in 3 months) and **3%** (the page confirms a fee exists)                                                                                                                          |
| Active Cash                    | Welcome offer                                                       | opencard $200 (July); benefits $100                   | **$100 after $500 in 3 months** (issuer)                                                                                                                                                                                                                                                                  |
| Active Cash                    | Program                                                             | open-points: Wells Fargo Rewards points               | **Cash rewards** (issuer: "2% cash rewards")                                                                                                                                                                                                                                                              |
| Autograph                      | 3x EV charging                                                      | only us-credit-card-benefits                          | **Included**: the issuer footnote lists EV charging under gas                                                                                                                                                                                                                                             |
| BofA Customized Cash           | Choice rate                                                         | 6% first year / 3% after                              | **3% choice rule** (6% for the first year after account opening isn't modelled yet). Choice groups are stored as each group's main category (gas, online shopping, dining, travel, drugstores, home improvement). **The $2,500 quarterly cap is shared with the 2% grocery and wholesale-club rates**     |
| BofA Customized Cash           | Foreign fee                                                         | opencard 3%                                           | Not on the issuer page; **3%** from the CFPB card database and reviews                                                                                                                                                                                                                                    |
| Altitude Go                    | Foreign fee                                                         | unknown                                               | **3%**: U.S. Bank added the fee in 2024. Older sources saying 0% are stale                                                                                                                                                                                                                                |
| Altitude Go                    | Dining cap                                                          | in a label only                                       | **4x on the first $2,000 each quarter, then 1x** (issuer)                                                                                                                                                                                                                                                 |
| Bilt Blue / Obsidian           | Rent and mortgage                                                   | opencard 1.25x; benefits 0.5x                         | **0.5x–1.25x, set each billing cycle by your card spending vs. your housing payment.** Modelled at 1x (the 75% tier), with the table in the note                                                                                                                                                          |
| Bilt Blue / Obsidian           | Bilt partner restaurants (up to 4x / 6x)                            | opencard                                              | **Not modelled**: it varies by restaurant and needs Bilt's partner list                                                                                                                                                                                                                                   |
| Bilt Obsidian                  | 3x                                                                  | choice dining or grocery                              | **Choice rule** (dining default, change yearly in January). Grocery's $25,000 annual cap isn't modelled; dining is uncapped                                                                                                                                                                               |
| Bilt Obsidian                  | 2x direct travel                                                    | benefits: hotels, flights, car rental direct          | **2x on other travel (all travel)**, per the issuer                                                                                                                                                                                                                                                       |
| Bilt Blue / Obsidian           | Welcome offer                                                       | —                                                     | **$100 / $200 in Bilt Cash on approval, no spend required** (Bilt Cash, not a statement credit)                                                                                                                                                                                                           |
| Blue Cash Everyday             | Caps                                                                | $6,000 per category                                   | **Each 3% category (U.S. supermarkets, online retail, gas) has its own $6,000 calendar-year cap**, per Amex's cardmember agreement                                                                                                                                                                        |
| Blue Cash Everyday / Preferred | Foreign fee                                                         | opencard 2.7%; benefits unknown                       | **2.7%** (cardmember agreements)                                                                                                                                                                                                                                                                          |
| Blue Cash Preferred            | Rideshare                                                           | benefits: separate 3x rideshare                       | **Part of 3x transit** (trains, taxis, rideshare, ferries, tolls, parking, buses, subways; not airfare, car rental or cruises)                                                                                                                                                                            |
| Blue Cash cards, Delta Gold    | Welcome offers and credits                                          | datasets (December 2026)                              | The product pages render by script, and the agreements don't list offers. **Taken from the datasets and marked as such**: BCE $200 / $2,000 / 6 months; BCP $300 / $3,000 / 6 months; Delta Gold 80k / $2,000 / 6 months; Disney $7 / $10 monthly; Home Chef $15; Delta Stays $100; rideshare $10 monthly |
| Delta Gold                     | Restaurants                                                         | benefits: U.S. only                                   | **Worldwide**, per Amex's Delta Gold benefits guide ("restaurants worldwide, including takeout and delivery in the U.S."). Amex's own pages disagree with each other                                                                                                                                      |
| Hilton Surpass                 | First-year fee                                                      | opencard and benefits: $0 first year                  | **$150 from the start**: Amex's terms page dated 2026-12-12 shows no intro fee                                                                                                                                                                                                                            |

---

## 2026-12-12 · Five more verified cards, rotating calendars, merchant catalog (Phase 1, step 2)

Cards chosen from entry level to highest level, one per major issuer. Each was checked on the issuer's own page, cross-checked against all three datasets, and verified by Steven Rud.

### Discover it Cash Back (`discover-it-cash-back`)

Source: <https://www.discover.com/credit-cards/cash-back/it-card.html>

| Field                   | Datasets                                      | Issuer / research (chosen)                                                                                                                                                                                                                                                           |
| ----------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Issuer                  | `discover` (all sources)                      | **`capital-one`**. Discover is "a division of Capital One, N.A." since Discover Bank merged into it. The site footer says © Capital One, and applications go through capitalone.com. The network stays **Discover**. `discover.com` now counts as a Capital One issuer domain        |
| Open to new applicants? | —                                             | **Yes**: the page has live "Apply Now" buttons. Only the Discover it Secured was paused in 2026, and it has reopened                                                                                                                                                                 |
| Foreign transaction fee | opencard 0; benefits unknown                  | **None** (Discover's foreign-transaction-fee page)                                                                                                                                                                                                                                   |
| Welcome offer           | opencard none; benefits $200 / $500 / 90 days | **$200 after $500 in 3 months, plus Cashback Match** (first-year cash back matched). Stored as `conditions.cashback_match: first_year`                                                                                                                                               |
| Q4 2026 categories      | —                                             | The issuer calendar widget didn't load. NerdWallet, TPG and Forbes agree on **restaurants, entertainment and utilities**. Utilities includes internet and phone, so it's mapped to `utilities` + `phone_internet`. One outlier page listed Chase's categories (Red Cross, groceries) |
| Q1 2027 categories      | —                                             | **Grocery stores, home improvement, department stores**, per most sources and Capital One's December 1 announcement. Grocery excludes Walmart and Target, and wholesale clubs. One outlier listed Chase's grocery + streaming                                                        |
| Activation dates        | —                                             | Discover publishes no activation window (activate any time; 5% isn't backdated), so **no dates were guessed**                                                                                                                                                                        |

### Capital One Savor (`capital-one-savor`)

Source: <https://www.capitalone.com/credit-cards/savor/>

| Field                        | Datasets                                     | Issuer / research (chosen)                                                                                                                             |
| ---------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Name                         | "Capital One Savor Cash Rewards" / "Savor"   | **"Capital One Savor Rewards"** (the issuer page's name)                                                                                               |
| Network                      | opencard **Mastercard**; benefits **Visa**   | **Mastercard.** New accounts are World Elite Mastercard. Accounts product-changed from other cards keep their old network, which explains Visa reports |
| 5% via Capital One Travel    | hotels + rental cars                         | **Hotels, vacation rentals and rental cars**: vacation rentals were missing                                                                            |
| 8% Capital One Entertainment | opencard unmapped; benefits as a portal rate | **Merchant rule** (`capital-one-entertainment`)                                                                                                        |
| Grocery exclusions           | superstores                                  | **Superstores like Walmart and Target** (issuer FAQ). The issuer page says nothing about warehouse clubs, so no exclusion is invented                  |
| Welcome offer                | $200 / $500 / 90 days                        | **$200 after $500 in 3 months** (match)                                                                                                                |

The `capital-one-savorone` draft ($39 fee, likely the fair-credit version) is a different product and stays a draft.

### Chase Freedom Flex (`chase-freedom-flex`)

Source: <https://creditcards.chase.com/cash-back-credit-cards/freedom/flex>

| Field                   | Datasets                                      | Issuer (chosen)                                                                                                                                                                   |
| ----------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Foreign transaction fee | opencard **3%**; open-points 0                | **None.** The issuer marks "no foreign transaction fees" as NEW, so opencard-db is outdated                                                                                       |
| Lyft                    | opencard unmapped; benefits merchant-specific | **2% Lyft merchant rule through 2027-09-30**                                                                                                                                      |
| Welcome offer           | 20,000 points / $500 / 3 months               | **$200 (20,000 points) after $500 in 3 months** (match). Not available if a bonus for this card was received in the last 24 months                                                |
| DoorDash                | $10 per quarter                               | **$10 per quarter on one non-restaurant order with DashPass** (match), through 2029                                                                                               |
| Pooling                 | —                                             | **Pools into Ultimate Rewards (`chase-ur`) when you hold a Sapphire Preferred**                                                                                                   |
| Q4 2026                 | —                                             | Issuer calendar: **grocery stores (excl. Walmart and Target), dining, American Red Cross**. Activation opened 2026-09-15; the deadline of 2026-12-14 comes from secondary sources |
| Q1 2027                 | —                                             | Issuer calendar: **grocery stores (excl. Walmart and Target), top streaming services**. Activation opens 2026-12-15; the deadline of 2027-03-14 comes from secondary sources      |

### Citi Strata Premier (`citi-strata-premier`)

Source: <https://www.citi.com/credit-cards/citi-strata-premier-credit-card>

| Field           | Datasets                                             | Issuer / research (chosen)                                                                                                                                                                                                                                                |
| --------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Welcome offer   | open-points and benefits: 60,000 / $4,000 / 3 months | The issuer page fills in the numbers by script, so they weren't readable. **60,000 points after $4,000 in 3 months**: two datasets dated December plus most current sources. Outliers: 70k (June 2026) and 75k (a stale CNBC banner). Provenance is marked as open-points |
| 3x travel       | opencard: **all travel**                             | **Air travel and other hotel purchases only** → `airfare` + `hotels`, not all of travel                                                                                                                                                                                   |
| 3x EV charging  | missing in open-points                               | **3x gas and EV charging** (issuer)                                                                                                                                                                                                                                       |
| 10x Citi Travel | hotels + car rentals                                 | **Hotels, car rentals and attractions** (attractions → portal entertainment)                                                                                                                                                                                              |
| Hotel benefit   | $100 per year                                        | **$100 off one $500+ hotel stay (before taxes and fees) per calendar year**, booked through Citi Travel. It's applied at booking, but is modelled as an annual credit                                                                                                     |

### The Platinum Card from American Express (`amex-platinum`)

Source: <https://www.americanexpress.com/us/credit-cards/card/platinum/> plus Amex's benefit pages.

| Field                            | Datasets                                               | Issuer / research (chosen)                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Annual fee                       | $895 (all three)                                       | The fetched issuer page was cut off before the fee. **$895**: all three datasets and current reviews agree                                                                                                                                                                                                                                                                                                    |
| Welcome offer                    | open-points and benefits: 175,000 / $12,000 / 6 months | **"As high as" 175,000 after $12,000 in 6 months.** Amex shows the exact amount during the application, so it can vary. This is not printed on the fetched page                                                                                                                                                                                                                                               |
| 5x flights                       | opencard: portal only                                  | **Category rule (airfare)**: the issuer says booked directly with airlines _or_ through Amex Travel. Capped at **$500,000 per calendar year**, then 1x                                                                                                                                                                                                                                                        |
| 2x prepaid car rentals / cruises | benefits: 2x                                           | **Not modelled.** The issuer's earn summary lists only 5x flights and 5x prepaid hotels. Flagged for the next re-verification                                                                                                                                                                                                                                                                                 |
| Credits                          | benefits: 13 credits                                   | **13 credits**, each confirmed on Amex pages: hotel $300 twice a year, Resy $100 per quarter, digital entertainment $25 per month, Uber Cash $15 per month + $20 in December (two credits), Uber One $120, airline fee $200, CLEAR+ $219, lululemon $75 per quarter, Walmart+ $12.95 per month, Equinox $300, Oura $200 per calendar year, Global Entry $120 every 4 years (TSA PreCheck $85 every 4.5 years) |
| SoulCycle                        | —                                                      | It ends 2027-02-01 per Amex, so it isn't modelled                                                                                                                                                                                                                                                                                                                                                             |

### Sapphire Preferred: streaming

- The 3x streaming rate was a rule on the whole `streaming` category.
- It's now **17 merchant rules** for Chase's named services: Apple Music, Apple TV, Disney+, ESPN+, Fubo, HBO Max, Hulu, Netflix, Pandora, Paramount+ (incl. Showtime), Peacock, SiriusXM, Sling, Spotify, YouTube Premium, YouTube TV, Fandango at Home (formerly Vudu).
- Re-verified the same day, and logged in `changelog.yaml`.

### Category added (reported per your instruction)

- **`department_stores`**, needed for Discover's Q1 2027 5% category.
- The 9 department and off-price store merchants use it: Macy's, Nordstrom, Kohl's, JCPenney, Dillard's, TJ Maxx, Ross, Saks, Bloomingdale's.

### Merchant catalog

- **231 merchants** in `catalog/merchants/`: grocers, wholesale clubs, superstores, online grocery, dining and delivery, airlines, hotels, online travel agencies, car rental, transit, gas, EV charging, streaming, entertainment, online retail, drugstores, home improvement, department stores, phone/internet, utilities, insurance, plus subscriptions.
- Each has a default category and a confidence level (high / medium / low).
- Known coding quirks are noted. For example, warehouse-club and grocery fuel codes as gas, and Walmart and Target code as superstores.

### Deferred

- **Minimum-purchase field on earn rules** (Peloton's $150 minimum) moves to step 7, where the engine loads rules from the database. It needs a database column and engine support.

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
