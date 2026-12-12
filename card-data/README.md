# card-data: the card database source of truth

Everything users see about card products comes from this directory, compiled and seeded by the `carddata` CLI (`tools/carddata`). Card data is **hand-verified against issuer websites**. Open datasets are used only as draft input. The full workflow is in [docs/DATA_PIPELINE.md](../docs/DATA_PIPELINE.md).

```
card-data/
├─ catalog/                 VERIFIED data (hand-edited YAML, reviewed in git)
│  ├─ issuers.yaml, networks.yaml, programs.yaml, valuations.yaml, categories.yaml
│  ├─ issuer-rules.yaml, transfer-partners.yaml, product-change-paths.yaml
│  ├─ rotating/<year>-Q<n>.yaml          rotating categories per quarter
│  ├─ merchants/*.yaml                    merchant catalog (Phase 1)
│  └─ cards/<issuer>/<slug>.yaml          one file per VERIFIED card
├─ drafts/<issuer>/<slug>.yaml   importer output awaiting review (tracked; regenerated)
├─ review/REVIEW.md (+ .json)    conflicts, missing fields, unmapped values (regenerated)
├─ upstream/                     fetched third-party snapshots (git-IGNORED)
│  └─ manifest.json              source, commit SHA, fetch time, license hashes (tracked)
├─ schema/*.schema.json          JSON Schemas generated from the Pydantic models
├─ changelog.yaml                user-facing data changelog
├─ ATTRIBUTION.md                credits for the data we use (generated)
└─ dist/catalog.json             built output (git-ignored)
```

**Rules** (enforced by `carddata validate`):

- No image files, issuer logos or card art. No URLs with tracking or affiliate parameters.
- Effective-dated entries (fees, earn rules, caps, credits, sign-up bonuses) are never edited in place. Close the old entry (`valid_to`) and add a new one.
- A `verified` card needs `last_verified_on`, `verified_by`, and a source URL on the issuer's own domain.
- Every fetched upstream dataset is credited in `THIRD_PARTY_NOTICES.md` and `ATTRIBUTION.md`.
- The golden engine scenarios must pass.

Money is integer cents, rates are decimals, dates are ISO (`YYYY-MM-DD`).
