from datetime import date

import pytest

from app.course import (
    BIOMES,
    HAZARD_POINTS,
    MED_POINTS,
    METER_POINTS,
    SOLIDS,
    TOILET_POINTS,
    TP_POINTS,
    check_finish,
    chunk_length,
    compute_score,
    daily_seed,
    generate_chunk,
)


def test_score_coefficients_match_the_phone():
    assert (METER_POINTS, TOILET_POINTS, MED_POINTS, TP_POINTS, HAZARD_POINTS) == (10, 750, 40, 25, 30)
    assert compute_score(1000, 1, 1, 1, 1) == 100 + 750 + 40 + 25 - 30
    assert compute_score(0, 0, 0, 0, 12) == 0


def test_daily_seed_is_stable_and_changes_with_the_day():
    monday = date(2026, 12, 14)
    assert daily_seed(monday) == daily_seed(monday)
    assert daily_seed(monday) != daily_seed(date(2026, 12, 15))
    assert 0 <= daily_seed(monday) < 2**31


def test_same_seed_builds_the_same_hallway():
    assert generate_chunk(5, 3) == generate_chunk(5, 3)
    assert chunk_length(5, 3) == generate_chunk(5, 3)["length_m"]


def test_chunks_tile_without_a_gap():
    previous = generate_chunk(42, 0)
    assert previous["start_m"] == 0
    assert previous["end_m"] == previous["start_m"] + previous["length_m"]
    for index in range(1, 12):
        chunk = generate_chunk(42, index)
        assert chunk["start_m"] == previous["end_m"]
        assert chunk["biome"]["id"] == BIOMES[index % len(BIOMES)]["id"]
        previous = chunk


def test_every_row_leaves_a_lane_and_ends_at_a_toilet():
    for seed in (1, 2, 7, 99, 123456, 2**31 - 1):
        previous_end = 0
        for index in range(18):
            chunk = generate_chunk(seed, index)
            assert chunk["start_m"] == previous_end
            previous_end = chunk["end_m"]
            rows: dict[int, set[int]] = {}
            toilets = [ent for ent in chunk["entities"] if ent["kind"] == "toilet"]
            assert len(toilets) == 1
            assert toilets[0]["at_m"] == chunk["end_m"] - 4
            assert toilets[0]["lane"] in (0, 1, 2)
            for ent in chunk["entities"]:
                assert ent["lane"] in (0, 1, 2)
                if ent["kind"] in SOLIDS:
                    rows.setdefault(ent["at_m"], set()).add(ent["lane"])
                    assert ent["at_m"] <= chunk["end_m"] - 18
            ordered = sorted(rows)
            for earlier, later in zip(ordered, ordered[1:]):
                assert later - earlier >= 10, (seed, index, earlier, later)
            for lanes in rows.values():
                assert len(lanes) <= 2


def test_a_paced_run_scores_and_a_teleport_does_not():
    chunk = generate_chunk(3, 0)
    toilet = next(ent for ent in chunk["entities"] if ent["kind"] == "toilet")
    meters = float(toilet["at_m"])
    elapsed = int(meters / 8 * 1000)
    judged = check_finish(3, meters, 1, 0, 0, 0, elapsed, wall_s=elapsed / 1000 + 1)
    assert judged["score"] == int(round(round(meters * 100) / 10)) + TOILET_POINTS
    assert judged["biome_id"] == "apartment"

    with pytest.raises(ValueError):
        check_finish(3, 500, 0, 0, 0, 0, 1000, wall_s=30)
    with pytest.raises(ValueError):
        check_finish(3, 40, 6, 0, 0, 0, 20000, wall_s=30)
