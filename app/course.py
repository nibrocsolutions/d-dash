"""Hallways for Diarrhea Dash 2.

The phone plays the course. The server builds it from a seed and is the
source of truth for the score, so a claimed result has to fit the hallway
and the clock. Seeds are integers on purpose: random.Random(str) is not
stable across processes.
"""

from __future__ import annotations

import hashlib
import random
from datetime import date

METER_POINTS = 10
TOILET_POINTS = 750
MED_POINTS = 40
TP_POINTS = 25
HAZARD_POINTS = 30
MAX_METERS_PER_SECOND = 12.5

SOLIDS = frozenset({"door", "spill", "burrito"})

BIOMES = (
    {"id": "apartment", "name": "The Apartment", "quip": "The burrito was a mistake."},
    {"id": "office", "name": "The Office", "quip": "This meeting could have been a bathroom."},
    {"id": "foodcourt", "name": "The Food Court", "quip": "Every special is a threat."},
    {"id": "airplane", "name": "The Airplane", "quip": "The fasten-seatbelt light is personal."},
    {"id": "wedding", "name": "The Wedding", "quip": "Hold it through the vows."},
    {"id": "subway", "name": "The Last Train", "quip": "Next stop might have a door that locks."},
)

SOLID_WEIGHTS = {
    "apartment": (("door", 5), ("spill", 3), ("burrito", 2)),
    "office": (("door", 6), ("spill", 3), ("burrito", 2)),
    "foodcourt": (("burrito", 6), ("spill", 3), ("door", 2)),
    "airplane": (("door", 6), ("spill", 3), ("burrito", 1)),
    "wedding": (("spill", 5), ("door", 3), ("burrito", 2)),
    "subway": (("door", 4), ("spill", 3), ("burrito", 4)),
}


def mix(seed: int, index: int, salt: int) -> int:
    x = (seed + index * 0x9E3779B1 + salt * 0x85EBCA6B) & 0xFFFFFFFFFFFFFFFF
    x = (x ^ (x >> 30)) * 0xBF58476D1CE4E5B9 & 0xFFFFFFFFFFFFFFFF
    x = (x ^ (x >> 27)) * 0x94D049BB133111EB & 0xFFFFFFFFFFFFFFFF
    return x ^ (x >> 31)


def rng_for(seed: int, index: int, salt: int) -> random.Random:
    return random.Random(mix(seed, index, salt))


def daily_seed(day: date) -> int:
    digest = hashlib.sha256(f"ddash2:{day.isoformat()}".encode()).hexdigest()
    return int(digest[:8], 16) & 0x7FFFFFFF


def biome_view(index: int) -> dict:
    base = BIOMES[index % len(BIOMES)]
    loop = index // len(BIOMES)
    name = base["name"] if loop == 0 else f"{base['name']} {loop + 1}"
    quip = base["quip"] if loop == 0 else "Same hallway. Worse timing."
    return {"id": base["id"], "name": name, "quip": quip, "loop": loop, "index": index}


def chunk_length(seed: int, index: int) -> int:
    rng = rng_for(seed, index, 1)
    loop = index // len(BIOMES)
    return 102 + loop * 8 + rng.randint(0, 18)


def chunk_start(seed: int, index: int) -> int:
    total = 0
    for i in range(index):
        total += chunk_length(seed, i)
    return total


def _pick(rng: random.Random, weights: tuple[tuple[str, int], ...]) -> str:
    total = sum(weight for _, weight in weights)
    roll = rng.randrange(total)
    upto = 0
    for kind, weight in weights:
        upto += weight
        if roll < upto:
            return kind
    return weights[-1][0]


def _entity(index: int, n: int, kind: str, lane: int, at_m: int) -> dict:
    return {"id": f"{index}-{n}", "kind": kind, "lane": lane, "at_m": at_m}


def generate_chunk(seed: int, index: int) -> dict:
    if index < 0 or index > 400:
        raise ValueError("That stretch is not on the map.")
    rng = rng_for(seed, index, 2)
    view = biome_view(index)
    loop = view["loop"]
    length = chunk_length(seed, index)
    start = chunk_start(seed, index)
    entities: list[dict] = []
    cursor = start + 12
    stop = start + length - 18
    gap_base = max(10, 13 - loop)
    n = 0
    while cursor < stop:
        cursor += rng.randint(gap_base, gap_base + 4)
        if cursor >= stop:
            break
        lanes = [0, 1, 2]
        rng.shuffle(lanes)
        double_p = min(0.75, 0.28 + loop * 0.1)
        block_count = 2 if rng.random() < double_p else 1
        for lane in lanes[:block_count]:
            kind = _pick(rng, SOLID_WEIGHTS[view["id"]])
            entities.append(_entity(index, n, kind, lane, cursor))
            n += 1
        if rng.random() < max(0.25, 0.62 - loop * 0.1):
            pickup = "pepto" if rng.random() < 0.6 else "tp"
            entities.append(_entity(index, n, pickup, lanes[block_count], cursor))
            n += 1
    toilet_at = start + length - 4
    entities.append(_entity(index, n, "toilet", rng.randrange(3), toilet_at))
    return {
        "index": index,
        "biome": {"id": view["id"], "name": view["name"], "quip": view["quip"]},
        "loop": loop,
        "start_m": start,
        "length_m": length,
        "end_m": start + length,
        "entities": entities,
    }


def biome_at(seed: int, meters: float) -> dict:
    index = 0
    while index < 500:
        start = chunk_start(seed, index)
        length = chunk_length(seed, index)
        if meters < start + length:
            return biome_view(index)
        index += 1
    return biome_view(index)


def count_until(seed: int, meters: float) -> dict:
    totals = {"toilet": 0, "pepto": 0, "tp": 0, "solid": 0}
    index = 0
    while index < 500:
        chunk = generate_chunk(seed, index)
        if chunk["start_m"] > meters:
            break
        for ent in chunk["entities"]:
            if ent["at_m"] > meters:
                continue
            kind = ent["kind"]
            if kind in totals:
                totals[kind] += 1
            elif kind in SOLIDS:
                totals["solid"] += 1
        index += 1
    return totals


def compute_score(centimeters: int, toilets: int, meds: int, rolls: int, hazards: int) -> int:
    raw = (
        int(round(centimeters / 10))
        + toilets * TOILET_POINTS
        + meds * MED_POINTS
        + rolls * TP_POINTS
        - hazards * HAZARD_POINTS
    )
    return max(0, raw)


def check_finish(
    seed: int,
    meters: float,
    toilets: int,
    meds: int,
    rolls: int,
    hazards: int,
    elapsed_ms: int,
    wall_s: float,
) -> dict:
    if min(meters, toilets, meds, rolls, hazards, elapsed_ms) < 0:
        raise ValueError("That score smells off.")
    if elapsed_ms > 3_600_000 or meters > 20_000:
        raise ValueError("That dash ran too long to be believed.")
    if elapsed_ms > (wall_s + 4) * 1000:
        raise ValueError("That clock ran ahead of the house.")
    centimeters = int(round(meters * 100))
    max_cm = int((elapsed_ms / 1000) * MAX_METERS_PER_SECOND * 100) + 200
    if centimeters > max_cm:
        raise ValueError("Nobody sprints that fast.")
    caps = count_until(seed, meters + 1.2)
    if toilets > caps["toilet"]:
        raise ValueError("That many bathrooms were not on the route.")
    if meds > caps["pepto"] or rolls > caps["tp"] or hazards > caps["solid"]:
        raise ValueError("That score smells off.")
    biome = biome_at(seed, meters)
    return {
        "score": compute_score(centimeters, toilets, meds, rolls, hazards),
        "centimeters": centimeters,
        "biome_id": biome["id"],
        "biome_name": biome["name"],
    }
