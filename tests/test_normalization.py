from __future__ import annotations

import pytest

from lib.candidate_normalization import (
    build_candidate_id,
    infer_duration,
    infer_program_family,
    normalize_candidate_record,
)
from lib.common import slugify


def test_slugify_normalizes_ascii_text() -> None:
    assert slugify("Johns Hopkins / Homewood Campus") == "johns-hopkins-homewood-campus"


def test_candidate_id_stays_stable_for_same_core_identity() -> None:
    first = build_candidate_id(
        country="US",
        region="MD",
        name="Engineering Innovation",
        city="Baltimore",
        venue_name="venue to be confirmed",
        canonical_url="https://ei.jhu.edu/?utm_source=test",
        record_basis="venue_candidate_pending_confirmation",
    )
    second = build_candidate_id(
        country="US",
        region="MD",
        name="Engineering Innovation",
        city="Baltimore",
        venue_name="venue to be confirmed",
        canonical_url="https://ei.jhu.edu/",
        record_basis="venue_candidate_pending_confirmation",
    )
    assert first == second


def test_duration_inference_detects_one_week_plus() -> None:
    result = infer_duration("Residential offerings include one week or longer programs for teens.")
    assert result["label"] == "one-week-plus"
    assert result["min_days"] == 7


def test_duration_inference_keeps_single_session_labels() -> None:
    assert infer_duration("Live on campus in our immersive four-week programs.") == {
        "label": "four-week",
        "min_days": 28,
        "max_days": 28,
    }
    assert infer_duration("We provide 7 1-week sessions of summer camp.")["label"] == "1-week"
    assert infer_duration("Campers stay two weeks.")["max_days"] == 14


@pytest.mark.parametrize(
    ("text", "label", "min_days", "max_days"),
    [
        ("Offering one-week, two-week, and three-week camp sessions.", "1-to-3-week", 7, 21),
        ("Offers 10 day, 1, 2 & 3 week summer camp sessions for ages 6 - 16.", "1-to-3-week", 7, 21),
        ("Offering 1-5 week sessions and over 45 activities, serving ages 5-17.", "1-to-5-week", 7, 35),
        ("An immersive two to three-week teen leadership program.", "2-to-3-week", 14, 21),
        ("Mishawaka offers two, four, six and eight week sessions.", "2-to-8-week", 14, 56),
    ],
)
def test_duration_inference_keeps_the_full_session_range(
    text: str, label: str, min_days: int, max_days: int
) -> None:
    assert infer_duration(text) == {"label": label, "min_days": min_days, "max_days": max_days}


def test_duration_inference_does_not_read_age_ranges_as_weeks() -> None:
    assert infer_duration("Ages 10-14, 2 week sessions.")["label"] == "2-week"


@pytest.mark.parametrize(
    "text",
    [
        "Escape to the woods for a weekend of fun family camping.",
        "Summer sessions, weekend retreats, and group rentals year-round.",
        "Parents receive weekly photo updates.",
    ],
)
def test_duration_inference_ignores_weekend_and_weekly(text: str) -> None:
    assert infer_duration(text) == {"label": "unknown", "min_days": None, "max_days": None}


def test_duration_inference_treats_unquantified_weeks_as_week_based() -> None:
    assert infer_duration("A weeklong wilderness adventure.")["label"] == "week-based"
    assert infer_duration("We are open 52 weeks a year.")["label"] == "week-based"


def test_weekend_family_camp_is_not_flagged_one_week_plus() -> None:
    normalized = normalize_candidate_record(
        {
            "title": "Family Camp",
            "snippet": "Escape to the woods for a weekend of fun family camping and adventure!",
            "url": "https://example.org/family-camp/",
        }
    )
    assert normalized["priority_flags"]["one_week_plus"] is False
    assert "confirm_duration" in normalized["validation_needs"]


def test_program_family_inference_is_conservative() -> None:
    families = infer_program_family("Pre-college engineering residential summer camp")
    assert "college-pre-college" in families
    assert "stem" in families


def test_program_family_inference_ignores_needles_inside_other_words() -> None:
    families = infer_program_family(
        "Overnight camp starts June 8 with transportation to explore local ecosystems, "
        "parts of the trail system, and perfect attendance awards."
    )
    assert families == ["unspecified"]


def test_program_family_inference_still_matches_word_forms() -> None:
    families = infer_program_family("Sports, sciences and martial arts for young dancers in a church retreat")
    assert families == ["stem", "arts", "sports", "faith-based"]


def test_normalize_candidate_record_supports_existing_discovery_style() -> None:
    normalized = normalize_candidate_record(
        {
            "candidate_name": "Johns Hopkins Engineering Innovation",
            "operator_name": "Johns Hopkins University",
            "city": "Baltimore",
            "region": "MD",
            "country": "US",
            "venue_name": "JHU campus (residential locations to be confirmed)",
            "canonical_url": "https://ei.jhu.edu/",
            "provisional_program_family_tags": ["college-pre-college", "residential", "four-week"],
            "overnight_evidence_snippet": "Live on campus in our immersive four-week programs.",
            "recent_activity_evidence_snippet": "Applications for Summer 2026 are open.",
            "uncertainty": "Exact residential venue needs confirmation.",
        }
    )
    assert normalized["record_basis"] == "venue_candidate_pending_confirmation"
    assert normalized["priority_flags"]["college_precollege"] is True
    assert normalized["priority_flags"]["one_week_plus"] is True
    assert "confirm_exact_venue" in normalized["validation_needs"]
