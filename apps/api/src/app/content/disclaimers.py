"""User-facing disclaimer texts (PROJECT_BRIEF.md ground rule 5).

Served by GET /api/v1/meta/disclaimers so web and mobile show identical wording.
"""

from __future__ import annotations

NOT_FINANCIAL_ADVICE = (
    "Not financial advice. This app provides general information to help you compare "
    "credit card rewards. It does not consider your full financial situation. Make your "
    "own decisions and consult a qualified professional if needed."
)
VERIFY_WITH_ISSUER = "Card terms change. Verify with the issuer before applying."
LAST_VERIFIED_LABEL = "Last verified"
DATA_MAY_DIFFER = (
    "Card data is compiled from issuer websites and open datasets, and may differ from "
    "the upstream sources and from the issuer's current terms."
)
NO_AFFILIATION = (
    "We are not affiliated with any card issuer and do not use referral or affiliate links."
)
