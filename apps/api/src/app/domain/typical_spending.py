"""A typical U.S. household's yearly spending by category, for valuing card rates before a
member has logged enough of their own (see spending_basis.py).

Source: U.S. Bureau of Labor Statistics, Consumer Expenditure Surveys, 2025, Table 2500
(all consumer units, calendar-year means; released 2026-10-29). Average annual
expenditures $81,905 over 137,994 thousand consumer units. Line items per category are in
docs/DATA_DECISIONS.md ("Typical household spending"). Online retail is an estimate: the
Census Bureau's Q3 2026 e-commerce share of retail (17.9%) applied to apparel, household
furnishings and housekeeping supplies; its apparel part is taken out of department stores
so nothing is counted twice. Rent is left out: the all-household mean includes owners,
and it would credit rent-rewards cards to everyone. Spending a member logs always counts.
"""

from __future__ import annotations

from types import MappingProxyType

TYPICAL_SOURCE = "U.S. BLS Consumer Expenditure Surveys, 2025 (Table 2500, all consumer units)"

# Yearly cents by category slug.
TYPICAL_YEARLY_CENTS = MappingProxyType(
    {
        "groceries": 6_491_00,
        "dining": 4_142_00,
        "gas": 2_494_00,
        "ev_charging": 10_00,
        "transit": 461_00,
        "airfare": 692_00,
        "hotels": 901_00,
        "car_rental": 139_00,
        "streaming": 227_00,
        "utilities": 3_330_00,
        "phone_internet": 2_617_00,
        "insurance": 3_175_00,
        "drugstores": 1_183_00,
        "personal_care": 475_00,
        "entertainment": 696_00,
        "fitness_clubs": 283_00,
        "home_improvement": 658_00,
        "department_stores": 1_650_00,
        "online_retail": 932_00,
        "healthcare": 1_488_00,
        "education": 1_583_00,
    }
)
