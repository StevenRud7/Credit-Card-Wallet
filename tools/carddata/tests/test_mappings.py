from __future__ import annotations

import pytest

from carddata.adapters.common import clean_name, normalized_key, plain_url
from carddata.mappings import LabelClassifier, category_parents, load_mapping
from carddata.paths import DataPaths


@pytest.fixture
def classifier(paths: DataPaths) -> LabelClassifier:
    return LabelClassifier.from_mapping(load_mapping("opencard")["labels"], category_parents())


@pytest.mark.parametrize(
    ("label", "targets"),
    [
        ("Restaurants", ["category:dining"]),
        ("U.S. supermarkets", ["category:groceries"]),
        ("Gas and EV charging stations", ["category:gas", "category:ev_charging"]),
        ("Travel purchased through Chase Travel", ["portal:travel_general"]),
        (
            "Hotels and rental cars booked through Capital One Travel",
            ["portal:hotels", "portal:car_rental"],
        ),
        ("Rotating quarterly categories (activation required)", ["rotating"]),
        ("Choice category (gas and EV charging, online shopping, dining, travel)", ["choice"]),
        # A parent category covers its children: no separate airfare/hotels rules.
        (
            "All other travel (airfare, trains, local transit, cruise lines, hotels, car rentals)",
            ["category:transit", "category:travel_general"],
        ),
        ("Rideshare, taxis, and public transit", ["category:transit"]),
    ],
)
def test_labels_map_to_targets(classifier: LabelClassifier, label: str, targets: list[str]) -> None:
    result = classifier.classify(label)
    assert result.report is None, result.report
    assert sorted(result.targets) == sorted(targets)


def test_rotating_activation_is_detected(classifier: LabelClassifier) -> None:
    assert classifier.classify(
        "Rotating quarterly categories (activation required)"
    ).requires_activation
    assert not classifier.classify("5% cash back rotating categories").requires_activation


@pytest.mark.parametrize(
    "label",
    [
        "Eligible United flights",  # brand-specific: needs the merchant catalog
        "Hotels participating in Marriott Bonvoy",
        "Dining at restaurants incl. takeout (new cardmembers, first 6 months)",  # intro rate
        "Top eligible spend category each billing cycle",  # needs a dedicated rule type
        "All purchases, first $1,500 spent per billing cycle",  # no category
    ],
)
def test_unmappable_labels_are_reported_not_guessed(
    classifier: LabelClassifier, label: str
) -> None:
    result = classifier.classify(label)
    assert result.report
    assert result.targets == []


def test_exclusions_are_extracted_and_do_not_look_like_brands(classifier: LabelClassifier) -> None:
    result = classifier.classify("Dining, grocery stores (excluding Target and Walmart) and travel")
    assert result.report is None
    assert sorted(result.targets) == [
        "category:dining",
        "category:groceries",
        "category:travel_general",
    ]
    assert result.exclusions == ["superstores"]


def test_qualifiers_become_notes(classifier: LabelClassifier) -> None:
    result = classifier.classify("Airline tickets purchased directly with airlines")
    assert result.targets == ["category:airfare"]
    assert "direct bookings only" in result.notes


def test_name_helpers() -> None:
    assert clean_name("Chase Freedom Flex® Credit Card") == "Chase Freedom Flex"
    assert normalized_key("chase", "Chase Sapphire Preferred® Card") == "chase:sapphire preferred"
    assert normalized_key("discover", "Discover it® Cash Back") == normalized_key(
        "discover", "Discover it"
    )
    # "+" is significant: One Key and One Key+ are different products.
    assert normalized_key("wells-fargo", "One Key") != normalized_key("wells-fargo", "One Key+")
    # Issuer words are only removed for the card's own issuer.
    assert normalized_key("chase", "IHG One Rewards Premier") == "chase:ihg one premier"
    assert plain_url("https://x.com/a?utm_source=y#z") == "https://x.com/a"
    assert plain_url("javascript:alert(1)") is None
