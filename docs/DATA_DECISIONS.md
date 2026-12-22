# Data decisions log

Every time sources disagree about card data (issuer, fees, earn rates, bonuses, credits, point
values) or a data source is chosen or rejected, the conflict, the research and the choice are
recorded here. **Rule:** the issuer's own website wins. When the issuer is silent, use the
majority of reputable secondary sources and note it.

Newest entries first. Dates are when the research was done.

---

## 2026-12-22 · Card batch 4: Apple Card (D4)

Researched on Apple's own pages (Apple publishes the card's terms for the issuer), cross-checked against opencard-db. Effective dates are the verification date, **2026-12-22**. Sources: <https://www.apple.com/apple-card/>, <https://support.apple.com/en-us/120400> (3% merchants, published 2026-09-25), <https://support.apple.com/en-us/HT209227> (Daily Cash, published 2026-09-14), <https://learn.applecard.apple/transition>.

### Issuer → **Goldman Sachs Bank USA** (new `goldman-sachs` issuer)

- **Today:** Apple's page says Apple Card is "issued by Goldman Sachs Bank USA, Salt Lake City Branch" (Apple Payments Services LLC is its service provider). The card name stays **Apple Card**; the issuer shows as "Goldman Sachs Bank USA" in the card details.
- **Announced move to Chase (not modelled):** Goldman Sachs, JPMorganChase and Apple announced on **2026-01-07** that Chase will become the issuer, "expected in approximately 24 months", "subject to closing conditions and regulatory approvals". Goldman "will continue to service Apple Card users until the transition to Chase is complete"; Mastercard stays the network; users don't reapply. Sources: Apple Newsroom (apple.com/newsroom/2026/01/chase-to-become-new-issuer-of-apple-card/), learn.applecard.apple/transition, Goldman Sachs and JPMorganChase press releases of the same day. When it happens, re-verify the card under `chase` (the slug `apple-card` can stay).
- **Changed:** `catalog/issuers.yaml` (new `goldman-sachs`: goldmansachs.com, plus apple.com and applecard.apple because Apple publishes the card terms, like the Bilt pages for Column).
- **Issuer rules:** none added. Goldman/Apple publish no application or bonus rules (the card has no welcome offer), and the rule guides don't list any.

### Earn modelling: payment method (assumes Apple Pay)

Daily Cash is 3% at Apple and select merchants (with Apple Pay), **2% with Apple Pay**, **1% with the titanium card or the card number**. The schema has no payment-method condition, so (data only, no schema or engine change):

- The **base rule is 2%**, with the note "With Apple Pay. 1% with the titanium card or the card number."
- **3% is one merchant rule per merchant**, each with a note on its conditions.
- **Caveat:** this assumes Apple Pay wherever it's accepted, so it **overstates** spending where Apple Pay isn't taken (1% there). A payment-method condition would fix it; it's a schema change and wasn't made.

### 3% merchant list (Apple support page 120400, checked 2026-12-22)

Apple (all purchases, incl. Monthly Installments; Apple's pages don't tie it to Apple Pay), Ace Hardware, Booking.com, ChargePoint, Duane Reade, Exxon and Mobil, Hertz, Nike, Uber, Uber Eats, Walgreens. All existed in `catalog/merchants/`, so **no merchants or categories were added**. Conditions worth knowing (in each rule's note):

- Booking.com: only prepaid stays and car rentals booked through Apple Card's exclusive Booking.com link (not pay-at-property, flights, packages). Modelled as a plain merchant rule, so it overstates bookings made without the link.
- Duane Reade: New York and New Jersey stores (plus U.S. online and in-app).
- Hertz: U.S. corporate locations booked on Hertz.com or the Hertz app only.
- Uber / Uber Eats: in the app or website, and only where Apple Pay is available (not split fares, group orders, Uber Family and similar).
- Exxon Mobil, Ace, Nike, Walgreens: U.S. only. Gift cards and drive-thru are excluded where Apple says so.

### Discrepancies and choices

| Field           | Datasets                                         | Issuer / research (chosen)                                                                                                                                                                   |
| --------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issuer          | opencard `goldman-sachs` (not in `issuers.yaml`) | **Goldman Sachs Bank USA** (Apple's page); issuer added. Chase transition logged above, not modelled                                                                                         |
| Base earn       | opencard 1x base; 2% and 3% unmapped             | **2% base (Apple Pay)** with the 1% note, plus 11 merchant rules at 3% (see above)                                                                                                           |
| 3% merchants    | opencard (2026-07-25): the same 10 plus Apple    | **Same list** on Apple's 2026-09-25 support page; Panera (removed 2025-02-01) and T-Mobile (in older reviews) are not on it                                                                  |
| Daily Cash      | opencard `cash`                                  | **`cash`**: Daily Cash goes to Apple Cash, Savings (Goldman Sachs) or, with neither set up, a credit on the card balance. All are cash at face value                                         |
| Fees            | opencard $0, FX 0%                               | **$0 annual, no foreign-transaction, late or over-the-limit fees** (Apple's page)                                                                                                            |
| Welcome offer   | none                                             | **None** (Apple advertises none)                                                                                                                                                             |
| Booking.com     | —                                                | Apple also mentions 2% Booking.com **Travel Credits**, "unaffiliated with Apple Card's Daily Cash program": **not modelled**                                                                 |
| Color           | opencard `#5b2a86` (purple)                      | **`#d4d6db`** (a generic soft titanium gray, after the titanium card; no Apple logo or art). The web's generic "other" issuer theme renders it as a blue-gray plastic card, which reads fine |
| Priority        | `normal`                                         | **`top`**: the 3% merchant list changes often, so it's re-checked weekly                                                                                                                     |
| Effective dates | 2026-07-25 (opencard)                            | **2026-12-22** (verification date)                                                                                                                                                           |

## 2026-12-22 · Card batch 4: Capital One and Discover (D1)

Four cards verified on the issuer's own pages, read on **2026-12-22**, cross-checked against opencard-db and us-credit-card-benefits. New rows start on that date. Names follow the verified Quicksilver ("Capital One ... Rewards"). Base colors are generic shades of silver that suggest each name. No category or merchant was added.

### Capital One QuicksilverOne (`capital-one-quicksilverone`)

Source: <https://www.capitalone.com/credit-cards/quicksilverone/>

| Field         | Datasets                              | Issuer / research (chosen)                                                                                                                                |
| ------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Annual fee    | $39 (both)                            | **$39**, also in the first year                                                                                                                           |
| Foreign fee   | opencard 0                            | **None** ("no hidden or foreign transaction fees")                                                                                                        |
| Earn          | 1.5% base only (both)                 | **1.5% base, plus 5% on hotels, vacation rentals and rental cars through Capital One Travel and 5% on Capital One Entertainment** (as on the Quicksilver) |
| Welcome offer | none (both)                           | **None** on the page                                                                                                                                      |
| Network       | opencard Mastercard; benefits unknown | The page doesn't name it. **Mastercard** (opencard; the Mastercard issuer page it cites refuses automated reads)                                          |
| Credit level  | —                                     | "Fair credit" on the page. Not modelled (no field)                                                                                                        |

**Product change:** QuicksilverOne → Quicksilver (`upgrade`, **anecdotal**): same 1.5% without the $39 fee. Upgraded Points (2026-09-29) lists it; Frequent Miler says Capital One's product changes are targeted.

### Capital One Quicksilver Rewards for Students (`capital-one-quicksilver-student-cash-rewards`)

Source: <https://www.capitalone.com/credit-cards/quicksilver-student/>

| Field         | Datasets                                                                      | Issuer / research (chosen)                                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Welcome offer | opencard $100 after $300 in 3 months (July); benefits $50 / $100 (2026-12-01) | **$100 after $300 in the first 3 months** ("limited time offer"). benefits is out of date                                                                  |
| Foreign fee   | unknown (both)                                                                | **None** ("You won't pay transaction fees when making purchases outside of the United States")                                                             |
| Earn          | opencard 1.5% base; benefits adds the 5% travel and entertainment             | **1.5% base, 5% hotels, vacation rentals and rental cars through Capital One Travel, 5% Capital One Entertainment.** The page prints "5%%" (a typo for 5%) |
| Network       | opencard Visa                                                                 | Not on the page. **Visa** (opencard)                                                                                                                       |
| Bonus rule    | —                                                                             | The page shows no "past 48 months" line, so no issuer rule was added. "No credit score is required to apply" isn't modelled                                |

### Capital One Quicksilver Secured Rewards (`capital-one-quicksilver-secured-cash-rewards`)

Source: <https://www.capitalone.com/credit-cards/quicksilver-secured/>

| Field          | Datasets              | Issuer / research (chosen)                                                                                                                          |
| -------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Foreign fee    | unknown (both)        | **None** ("no hidden or foreign transaction fees")                                                                                                  |
| Earn           | 1.5% base only (both) | **1.5% base, plus the same 5% Capital One Travel and Capital One Entertainment rates**                                                              |
| Deposit        | —                     | **$200 minimum refundable deposit** (more deposit, a higher line; maximum $1,000-$3,000). There's no deposit field, so it's in the base rule's note |
| Welcome offer  | none (both)           | **None**                                                                                                                                            |
| Network        | opencard Visa         | Not on the page. **Visa** (opencard)                                                                                                                |
| Product change | —                     | The page says you "could earn back your deposit and upgrade to an unsecured card" without naming the card. **No path added**                        |

### Discover it Chrome (`discover-it-chrome`)

Sources: <https://www.discover.com/credit-cards/cash-back/chrome/>, the Discover by Capital One cardmember agreement (Q3 2026, linked from the page)

| Field              | Datasets                                   | Issuer / research (chosen)                                                                                                                                                                                                                                       |
| ------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issuer             | `discover` (both)                          | **`capital-one`**, like the verified Discover it Cash Back (page: "You are now on a Capital One webpage", © 2026 Capital One). Network stays **Discover**. The card file now lives in `catalog/cards/capital-one/`                                               |
| Open to applicants | available (both)                           | **Yes**: "Apply Now" and pre-approval links on 2026-12-22, and no closure notice. **`available`**                                                                                                                                                                |
| Foreign fee        | opencard 0; benefits unknown               | The product page is silent and Discover's foreign-fee article no longer names its cards. The **cardmember agreement** says "We do not adjust the currency exchange rate or charge any currency conversion Fees". **None**                                        |
| Earn               | opencard 2% gas + dining; benefits adds EV | **2% at gas stations and restaurants on up to $1,000 combined each calendar quarter, then 1%; 1% everything else.** The footnote counts "some public electric vehicle charging stations" as gas, so **EV charging shares the cap** (as on the Autograph)         |
| Exclusions         | —                                          | Gas stations tied to supermarkets, supercenters or wholesale clubs "may not be eligible"; restaurants inside hotels or stores, food trucks and bakeries may not qualify; U.S. merchants only. Stored as superstore and wholesale-club exclusions plus rule notes |
| Welcome offer      | none; benefits note: Cashback Match        | **Cashback Match only** (all cash back from the first 365 days matched at the end of the first year, "exclusively for new cardholders"); **no $ bonus**. See below                                                                                               |
| Product change     | —                                          | Chrome → it Cash Back is reported only in undated forum posts, some saying Discover paused product changes during the move to Capital One. **No path added**                                                                                                     |

**Cashback Match, not modellable as a bonus.** The Discover it Cash Back stores it as `conditions.cashback_match: first_year` on its $200 bonus. The Chrome has no cash bonus to attach it to, and a sign-up bonus needs a fixed reward. Its value is the first year's own cash back, so any fixed amount would be made up. **No sign-up bonus row; the match is in the base rule's note.** Modelling it properly would need a "match first-year rewards" bonus type (for the lead).

### Issuer rules and product changes

- **Issuer rules:** none added. Capital One's two rules (`capital-one-6-months`, `capital-one-two-cards`) cover all its cards, these four included. None of the four pages states a card-specific bonus rule.
- **Product changes:** one added (QuicksilverOne → Quicksilver, above).

---

## 2026-12-14 · Two conservative valuations (your decision after Wave A)

- **U.S. Bank Rewards: 1.55 cents -> 1.0 cent.** The guide medians (TPG 1.6, FM 1.5) assume the Altitude Reserve's 1.5x travel redemption. The cards we cover (Altitude Go, Altitude Connect) redeem at 1 cent, so 1.55 overstated them by about half.
- **Hilton Surpass free night (after $15,000): 148,750 -> 95,000 points** (about $380 at 0.4 cents). The certificate has no points cap; Frequent Miler's 175,000 x 0.85 practical value is optimistic for most people. 95,000 points is a typical upscale standard-room award, so the fee check doesn't count on a luxury redemption.

---

## 2026-12-13 · Phase 2 data: issuer rules, transfer partners, household sharing, 10 cards, point awards (Wave A2)

New rows start on the verification date, **2026-12-13**. open-points (ODbL) was re-fetched (now also `data/us/transfers`, `rules` and `programs`) and used only as a cross-check; `carddata transfers` compares our transfer partners with it.

### Issuer rules (`catalog/issuer-rules.yaml`, 38 rules: 31 verified, 7 needs_review)

Issuers publish only card-level bonus rules; approval rules come from the two current rule guides (Frequent Miler, updated 2026; Upgraded Points, 2026-12-08). **official** = on the issuer's page, **widely_reported** = both guides agree, **anecdotal** = one source or the guides disagree (kept `needs_review`).

| Rule                                                                                                                                  | Research                                                                                                                                                     | Choice                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Chase 5/24                                                                                                                            | Both guides; Chase doesn't publish it                                                                                                                        | **Verified, widely reported.** `max_accounts: 4` in 24 months, any issuer, AU cards count                                         |
| Chase 2/30                                                                                                                            | FM "2/30"; UP "2 cards per month"                                                                                                                            | **Verified, widely reported**                                                                                                     |
| Chase card rules (not while holding; 24 months since this card's bonus; Sapphire once per card; IHG, Southwest and Marriott families) | Read on each Chase product page                                                                                                                              | **Official.** Sapphire is now once per card (the old 48-month family rule is gone)                                                |
| Amex once per lifetime                                                                                                                | Amex terms pages: "have or have had this Card"; the phrase "once per lifetime" isn't used                                                                    | **Official**, `on: this_card`, plus family rules: Gold (Gold or Platinum, widely reported), Delta Gold, Delta Platinum (official) |
| Amex 1-in-5, 2-in-90, 5 credit cards                                                                                                  | Both guides agree; charge cards excluded                                                                                                                     | **Verified, widely reported.** Counted cards are Amex credit cards only. The 10-charge-card limit (FM only) isn't modelled        |
| Citi 1/8, 2/65                                                                                                                        | Both guides                                                                                                                                                  | **Verified, widely reported**                                                                                                     |
| Citi 48-month (brief: card families)                                                                                                  | Now per card: Double Cash "in the past 48 months"; Strata cards "currently have or previously had" (once per card)                                           | **Two official rules** (`citi-48-month`, `citi-strata-once-per-card`)                                                             |
| Capital One one per 6 months; limit on open cards                                                                                     | **Guides disagree**: UP still lists 1/6 and a 2-card cap; FM says both are old wisdom contradicted by recent approvals                                       | **Anecdotal, needs_review**, shown as cautions                                                                                    |
| Capital One Venture X 48 months (official); Venture/VentureOne family 48 months                                                       | Venture X page; family rule from both guides (not on the pages read today)                                                                                   | Venture X verified; family rule **needs_review**                                                                                  |
| BofA 2/3/4                                                                                                                            | Both guides ("enforcement varies")                                                                                                                           | **Verified, widely reported** as three velocity rules                                                                             |
| BofA 7/12 (3/12 without a BofA account)                                                                                               | Both guides, inconsistent                                                                                                                                    | **Anecdotal, needs_review** (needs the banking relationship, which we don't ask)                                                  |
| Barclays 6/24                                                                                                                         | Both guides, "inconsistently applied"                                                                                                                        | **Anecdotal, needs_review**; no Barclays card is verified yet                                                                     |
| U.S. Bank inquiry sensitivity                                                                                                         | FM reports 5/12; UP doesn't list it                                                                                                                          | **Anecdotal, needs_review** (5 new cards in 12 months)                                                                            |
| U.S. Bank Altitude Connect                                                                                                            | Issuer: no bonus if you received this card's bonus "in the last five years"                                                                                  | **Official** (60 months)                                                                                                          |
| Wells Fargo new-card spacing                                                                                                          | **Issuer pages: 4 months**; FM and UP still say 6                                                                                                            | **Issuer wins: 4 months**, official                                                                                               |
| Wells Fargo bonus (brief: 15 months / cell-phone rule)                                                                                | Issuer: "have the card product … or opened one within the last 48 months". 15 months applies to the Choice Privileges cards (not in our catalog); UP says 16 | **Official 48 months from opening**                                                                                               |
| Bilt (Column)                                                                                                                         | Bilt: offers for "new Bilt Card 2.0 cardholders" (official); one Bilt card at a time (one secondary source)                                                  | First verified; second **needs_review**                                                                                           |

**Format:** `params` now have a fixed shape per `rule_type` (validated by `carddata validate`), every rule has an `effect` (`no_approval` / `no_bonus`), and `IssuerRuleType` gains **`not_while_holding`** (migration `0008`). The rule sources are seeded into `data_sources` and `issuer_rules.source_ids`.

### Transfer partners (`catalog/transfer-partners.yaml`, 95 rows)

| Program       | Issuer source                                                  | Ratio source                                                      | Discrepancies and choices                                                                                                                                                                                                                                                                    |
| ------------- | -------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chase UR      | Chase's transfer page lists 14 partners and the eligible cards | 1:1 (reviewers, open-points)                                      | open-points also lists **Cathay and Qantas**; Chase's own pages don't, so **left out**. **Hyatt is 4:3 with a Sapphire Preferred** (from 2026-06-15 for new accounts, 2026-10-01 for all) and 1:1 with a Sapphire Reserve: two rows with `requires_any` (TPG, NerdWallet, open-points agree) |
| Amex MR       | Membership Rewards terms (November 2026): rules, excise fee    | Upgraded Points (2026-12-01) and open-points agree on every ratio | Amex's partner pages fail to load (header overflow). Cathay, Emirates, JetBlue 5:4; Hilton 1:2; Aeromexico 5:8; Leaders Club 4:1                                                                                                                                                             |
| Capital One   | Capital One's partner page (2026-11-02) prints every ratio     | Issuer                                                            | Matches open-points. JetBlue 5:3; Emirates, JAL 2:1.5 (stored 4:3); Accor 2:1; I Prefer 1:2                                                                                                                                                                                                  |
| Citi ThankYou | Citi pages name partners but not ratios                        | open-points, TPG, UP                                              | The rows are the **Strata Premier / Elite** rates. No-fee cards transfer at 70% (e.g. 10:7); Double Cash only reaches the full rate when pooled with a Strata Premier (noted)                                                                                                                |
| Bilt          | Bilt's travel page lists 26 partners, "1:1 to almost all"      | UP (2026-12-10): Accor 3:2, I Prefer 1:2, Amtrak 2:1              | UP and open-points also list **Virgin Atlantic and Lufthansa Miles & More**; Bilt's own page doesn't, so **left out**. **Hyatt 1:1 until 2026-12-31, then 4:3** (Bilt, UP): two dated rows                                                                                                   |
| Wells Fargo   | Autograph Journey page: points transfer to partners            | UP (2026-09-28), open-points                                      | `wells-fargo-rewards` is now **transferable**. Choice and Wyndham 1:2                                                                                                                                                                                                                        |
| U.S. Bank     | —                                                              | —                                                                 | open-points lists partners for the **Altitude Reserve** only (not in our catalog); Altitude Go/Connect points can't transfer, so none                                                                                                                                                        |

- **Avios:** British Airways, Iberia, Aer Lingus, Qatar and Finnair all use Avios, so they map to one partner, `avios` (the note names the programs).
- **18 programs added** (with valuations): Aeroplan, Flying Blue, KrisFlyer, Virgin Atlantic, Asia Miles, Qantas, Emirates, Etihad, LifeMiles, Aeromexico, ANA, Turkish, JAL, Choice, Accor, I Prefer, Leaders Club, Amtrak. Values are the median of TPG, UP and FM as before (`valuations.yaml`); single-source values (Aeromexico, JAL, Amtrak) stay `needs_review`.
- **Not added (no published valuation yet):** TAP, EVA Air, Copa, Virgin Red, Royal Orchid Plus, Ethiopian, Miles & More.

### Household points sharing (`programs.yaml` `household_sharing`; migration `0008`)

| Program                         | Who can receive                                                | Limits / fee                                           | Confidence      | Note                                                                                                                                                                         |
| ------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chase UR (and cash-back UR)     | Household, **one member**                                      | Free                                                   | official        | Chase's program agreement: "only to another Chase card with Ultimate Rewards belonging to you or one member of your household"                                               |
| Amex MR                         | **Authorized users only**                                      | Into an AU's partner account, card issued 90+ days ago | official        | MR terms: points can't go "to someone else's Rewards Account"                                                                                                                |
| Citi ThankYou                   | **No one** (own accounts only)                                 | —                                                      | widely_reported | **Changed:** Points Sharing (100,000 a year to anyone) **ended 2026-05-17** (TPG, OMAAT, UP). Citi's public terms PDF (2022) is out of date. The brief's example is outdated |
| Capital One miles               | Anyone with a miles-earning Capital One card                   | Free, no limit, by phone                               | widely_reported | Capital One's pages are silent                                                                                                                                               |
| Bilt                            | No one                                                         | —                                                      | widely_reported | Only your own partner accounts                                                                                                                                               |
| Wells Fargo Rewards             | **No one** (own accounts only)                                 | —                                                      | widely_reported | **Changed:** gifting ended **2026-09-25** (FM, UP)                                                                                                                           |
| U.S. Bank (Go/Connect)          | Anyone with an Altitude Go/Connect                             | 20,000 points a year sent and received                 | official        | Program rules say "other qualifying … Accounts" without requiring the same owner                                                                                             |
| Bank of America points          | No one                                                         | —                                                      | official        | Premium Rewards rules: "You can't transfer or sell Points to another person" (2020 PDF)                                                                                      |
| United                          | Anyone (pool of 5)                                             | Free pooling                                           | widely_reported |                                                                                                                                                                              |
| Delta                           | Anyone                                                         | $0.01/mile + $30; 60,000 a year                        | official        | Delta FAQ                                                                                                                                                                    |
| American                        | Anyone                                                         | $5 per 1,000; 200,000 a year                           | widely_reported | One page says 300,000; majority 200,000                                                                                                                                      |
| Southwest                       | Anyone                                                         | $5 per 500 points                                      | widely_reported |                                                                                                                                                                              |
| Atmos (Alaska/Hawaiian)         | Anyone                                                         | Free pooling                                           | anecdotal       | One source                                                                                                                                                                   |
| JetBlue                         | Anyone (pool of 8)                                             | Free                                                   | widely_reported |                                                                                                                                                                              |
| Avios                           | Household (BA Household Account, 7)                            | Free                                                   | widely_reported |                                                                                                                                                                              |
| Marriott                        | Anyone                                                         | 100,000 sent / 500,000 received a year, free           | official        | Marriott terms 2.8                                                                                                                                                           |
| Hilton                          | Anyone (pool with 10)                                          | Free; 500,000 a year                                   | widely_reported |                                                                                                                                                                              |
| IHG                             | Anyone, **but only Diamond Elite / Business members can send** | Free; 500,000 a year                                   | widely_reported | Older sources mention a fee                                                                                                                                                  |
| Hyatt                           | Anyone                                                         | Free online since 2026-10-15; 525,000 a year           | widely_reported |                                                                                                                                                                              |
| Wyndham, partner programs, cash | Not researched                                                 |                                                        |                 | Cash back is money in your own account                                                                                                                                       |

**Pooling rules:** Freedom Flex, Freedom Unlimited and Freedom Rise pooling into Ultimate Rewards are now `household: true`. Double Cash stays `false` (Citi ended sharing).

### Ten more verified cards

| Card                          | Fee  | Discrepancies and choices                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chase Freedom Rise            | $0   | Foreign fee **3%** (Chase pricing page, matches opencard). opencard's 'dining first 6 months' rate is **not on the page** (dropped). Welcome offer: **$25 for autopay** (no spend). Pools into UR (Chase's Freedom Rise agreement: "combine points with your other eligible Chase cards that have Ultimate Rewards"). Chase upgrades it to Freedom Unlimited automatically (product-change path)                                                                                            |
| IHG One Rewards Premier       | $150 | **Fee is $150** (opencard $99, outdated). **Travel 5x ends 2026-12-31**; from 2027-01-01 only airfare (direct) and car rental agencies earn 5x, other travel 3x (dated rows). Free night cap **50,000** (was 40k). $15,000 in a **calendar year** → 15,000 points (point award) + Platinum status. Credits: $100 airline (through 2027), $25 F&B voucher a quarter, $25 TravelBank twice a year, Global Entry, DoorDash, Instacart. Network Mastercard (page's Mastercard notice, opencard) |
| Southwest Rapid Rewards Plus  | $99  | 2x Southwest; **2x gas + groceries on the first $5,000 combined per anniversary year** (cardmember-year cap); 2x Lyft through 2027. **3,000 anniversary points** as a point award. The page doesn't name the network; Visa (opencard). Inflight 25% back isn't a fixed credit (not modelled)                                                                                                                                                                                                |
| United Quest                  | $350 | **4x on United from the card**; the '10x' headline adds 6x MileagePlus member miles (as on the Explorer). 2x other travel (incl. transit/rideshare), dining, select streaming. Renowned Hotels 5x not modelled (no merchant). Rideshare $8/month + $4 extra in December. Two 10,000-mile award discounts as point awards (anniversary; $20,000 calendar-year spend). Foreign fee none (pricing page)                                                                                        |
| World of Hyatt                | $95  | 4x Hyatt, 2x dining, airfare (direct), transit and **fitness clubs** (new category `fitness_clubs`, reported per your instruction). Welcome offer is **4 Category 1-4 free nights**, modelled as 80,000 points (4 × 20,000). Free nights valued at **20,000 points** (Category 4 "moderate" price since Hyatt's May 2026 chart; FM uses the same)                                                                                                                                           |
| Capital One VentureOne        | $0   | Matches datasets. Network not on the page; Visa (opencard)                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Wells Fargo Autograph Journey | $95  | Matches open-points. $50 airline credit per account year                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| BofA Premium Rewards          | $95  | Matches. Airline incidental credit is **per calendar year** (program rules); TSA/Global Entry $100 every 4 years. BofA Rewards relationship bonus not modelled                                                                                                                                                                                                                                                                                                                              |
| BofA Travel Rewards           | $0   | **3x through the BofA Travel Center**: the product page shows only 1.5x (and was partly "temporarily unavailable"); NerdWallet and TPG both list 3x, so it's included as a portal rule (majority of secondary sources)                                                                                                                                                                                                                                                                      |
| U.S. Bank Altitude Connect    | $0   | 4x direct airfare, hotels, car rental (taxis, trains and cruises also 4x, not modelled); 4x gas + EV on $1,000 a quarter; 2x dining, groceries, streaming; superstores and wholesale clubs excluded. The TSA/Global Entry credit has no amount on the page (not modelled). Points redeem at about 1¢, while `us-bank-rewards` is valued at 1.55¢ (needs_review, flagged)                                                                                                                    |

**Not chosen:** Amex Green (Amex pages render by script, and Frequent Miler says it wasn't open to new applicants), Citi Strata and Strata Elite (welcome offers and foreign fees are filled in by script, unreadable), Amex Delta Platinum (script).

### Point awards (new card field `point_awards`, table `card_point_awards`)

| Card               | Award                                               | Points         | Basis                               | Why that value                                                                                                                              |
| ------------------ | --------------------------------------------------- | -------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Marriott Boundless | Anniversary Free Night                              | 35,000         | cardmember year                     | Its cap (Chase)                                                                                                                             |
| Hilton Surpass     | Free Night after $15,000                            | 148,750        | calendar                            | **No cap** (any standard room). Frequent Miler's practical cap 175,000 × its 0.85 flexibility factor (2026-07-06); conservative vs. 175,000 |
| IHG Premier        | Anniversary Free Night; 15,000 points after $15,000 | 50,000; 15,000 | cardmember year; calendar           | Cap (Chase)                                                                                                                                 |
| World of Hyatt     | Anniversary night; night after $15,000              | 20,000 each    | cardmember year; calendar           | Category 4 moderate price                                                                                                                   |
| United Quest       | 10,000-mile award discounts                         | 10,000 each    | cardmember year; calendar ($20,000) | Face value                                                                                                                                  |
| Southwest Plus     | Anniversary points                                  | 3,000          | cardmember year                     | Face value                                                                                                                                  |

Not added (verified cards, not re-verified today): United Explorer's 10,000-mile discount after $20,000 (already noted earlier).

### Carry-overs

- **Amex Platinum 2x prepaid car rentals / cruises: confirmed.** Amex Travel terms: Membership Rewards cards earn 2x on prepaid car rentals booked on AmexTravel.com or the app and on cruises ("Platinum … only eligible for 1 additional point on cruise reservations"). Added a 2x portal car-rental rule from 2026-12-13; cruises are in the note (no cruise category).
- **Citi Custom Cash: still not verified.** Citi's page is only a "no longer accepting applications" notice (2026-05-28), and no cardmember agreement could be found. The engine's automatic top category stays ready.

### Product-change paths (`catalog/product-change-paths.yaml`, 14)

Issuers don't publish these; from Frequent Miler's downgrade-path guide (2026-09-25) unless noted. Chase Sapphire → Preferred / Freedom cards, United Quest → Explorer, Amex Platinum → Gold, Blue Cash Preferred → Everyday (widely reported); Freedom Rise → Freedom Unlimited (official, automatic review); Capital One Venture X → Venture → VentureOne, Citi Strata Premier → Double Cash, BofA Premium Rewards → Travel Rewards / Customized Cash (anecdotal: targeted or unpredictable). Wells Fargo currently allows no Autograph Journey downgrade (FM), so none.

### Found while researching (for the lead)

- **Capital One** lets Savor/Quicksilver cash back move into a Venture account as miles, and **Wells Fargo** lets Active Cash rewards move into an Autograph account. Both would be pooling rules on already-verified cards; not added today.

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

Researched on each issuer's own page (or the issuer's terms page / cardmember agreement when the product page renders by script), cross-checked against all three datasets. **25 cards are now verified.** Effective dates are the verification date.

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

Cards chosen from entry level to highest level, one per major issuer. Each was checked on the issuer's own page, cross-checked against all three datasets, and verified against the issuer source links.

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

Verified against the issuer pages. Effective dates (`valid_from`) are the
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
