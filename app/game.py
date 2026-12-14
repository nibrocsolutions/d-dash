from __future__ import annotations

import secrets
from datetime import date, datetime, timezone

from sqlalchemy import func
from sqlalchemy.orm import Session
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.config import settings
from app.course import check_finish, daily_seed, generate_chunk
from app.models import Player, Run


class GameError(Exception):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status = status


def as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def house_today() -> date:
    try:
        zone = ZoneInfo(settings.daily_tz)
    except ZoneInfoNotFoundError:
        zone = ZoneInfo("America/New_York")
    return datetime.now(zone).date()


def clean_name(raw: str) -> str:
    name = "".join(ch for ch in raw if ch >= " " and ch != "\x7f")
    name = " ".join(name.split())
    if not name or len(name) > 16:
        raise GameError("Use 1 to 16 characters.")
    return name


def player_dict(player: Player) -> dict:
    return {"id": player.id, "name": player.name}


def list_players(db: Session) -> list[dict]:
    players = db.query(Player).order_by(func.lower(Player.name), Player.id).all()
    return [player_dict(player) for player in players]


def create_player(db: Session, raw_name: str) -> dict:
    name = clean_name(raw_name)
    existing = db.query(Player).filter(func.lower(Player.name) == name.lower()).first()
    if existing:
        raise GameError("That name is already pacing the hallway.", 409)
    player = Player(name=name)
    db.add(player)
    db.commit()
    db.refresh(player)
    return player_dict(player)


def rename_player(db: Session, player_id: int, raw_name: str) -> dict:
    player = db.get(Player, player_id)
    if player is None:
        raise GameError("That runner is gone.", 404)
    name = clean_name(raw_name)
    existing = (
        db.query(Player)
        .filter(func.lower(Player.name) == name.lower(), Player.id != player.id)
        .first()
    )
    if existing:
        raise GameError("That name is already pacing the hallway.", 409)
    player.name = name
    db.commit()
    return player_dict(player)


def delete_player(db: Session, player_id: int) -> None:
    player = db.get(Player, player_id)
    if player is None:
        raise GameError("That runner is gone.", 404)
    db.query(Run).filter(Run.player_id == player.id).delete()
    db.delete(player)
    db.commit()


def _abandon_open(db: Session, player_id: int) -> None:
    now = datetime.now(timezone.utc)
    open_runs = db.query(Run).filter(Run.player_id == player_id, Run.status == "playing").all()
    for run in open_runs:
        run.status = "abandoned"
        run.finished_at = now


def start_run(db: Session, player_id: int, mode: str) -> dict:
    player = db.get(Player, player_id)
    if player is None:
        raise GameError("Pick a runner first.", 404)
    if mode not in ("daily", "free"):
        raise GameError("Pick today's hallway or a free sprint.")
    _abandon_open(db, player.id)
    now = datetime.now(timezone.utc)
    day = ""
    if mode == "daily":
        today = house_today()
        day = today.isoformat()
        seed = daily_seed(today)
    else:
        seed = secrets.randbits(31)
    run = Run(
        player_id=player.id,
        mode=mode,
        seed=seed,
        status="playing",
        day=day,
        chunks_issued=1,
        started_at=now,
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return {
        "id": run.id,
        "mode": run.mode,
        "seed": run.seed,
        "day": run.day,
        "status": run.status,
        "chunk": generate_chunk(run.seed, 0),
    }


def _owned(db: Session, run_id: int, player_id: int) -> Run:
    run = db.get(Run, run_id)
    if run is None or run.player_id != player_id:
        raise GameError("That dash is not yours.", 404)
    return run


def get_run(db: Session, run_id: int, player_id: int) -> dict:
    run = _owned(db, run_id, player_id)
    return {
        "id": run.id,
        "mode": run.mode,
        "seed": run.seed,
        "status": run.status,
        "score": run.score,
        "meters": round(run.centimeters / 100, 1),
        "toilets": run.toilets,
        "elapsed_ms": run.elapsed_ms,
        "biome": run.biome,
        "day": run.day,
    }


def take_chunk(db: Session, run_id: int, player_id: int, index: int) -> dict:
    run = _owned(db, run_id, player_id)
    if run.status != "playing":
        raise GameError("That dash already ended.")
    if index > run.chunks_issued:
        raise GameError("Pick up the next stretch first.")
    if index == run.chunks_issued:
        run.chunks_issued = index + 1
        db.commit()
    return generate_chunk(run.seed, index)


def _best_by_player(runs: list[Run]) -> dict[int, Run]:
    best: dict[int, Run] = {}
    for run in runs:
        current = best.get(run.player_id)
        if current is None or (run.score, -run.elapsed_ms, -run.id) > (
            current.score,
            -current.elapsed_ms,
            -current.id,
        ):
            best[run.player_id] = run
    return best


def _board(db: Session, runs: list[Run]) -> list[dict]:
    players = {player.id: player.name for player in db.query(Player).all()}
    ordered = sorted(
        _best_by_player(runs).values(),
        key=lambda run: (-run.score, run.elapsed_ms, run.id),
    )
    return [
        {
            "player_id": run.player_id,
            "name": players.get(run.player_id, "Someone"),
            "score": run.score,
            "meters": round(run.centimeters / 100, 1),
            "toilets": run.toilets,
            "elapsed_ms": run.elapsed_ms,
            "biome": run.biome,
            "mode": run.mode,
        }
        for run in ordered[:20]
    ]


def _rank(board: list[dict], player_id: int, score: int) -> int:
    better = sum(1 for row in board if row["player_id"] != player_id and row["score"] > score)
    return better + 1


def home_payload(db: Session, player_id: int) -> dict:
    player = db.get(Player, player_id)
    if player is None:
        raise GameError("That runner is gone.", 404)
    _abandon_open(db, player.id)
    db.commit()
    runs = db.query(Run).filter(Run.player_id == player.id, Run.status == "shat").all()
    best = max(runs, key=lambda run: (run.score, -run.elapsed_ms), default=None)
    longest = max(runs, key=lambda run: run.elapsed_ms, default=None)
    most = max(runs, key=lambda run: (run.toilets, run.score), default=None)
    today = house_today().isoformat()
    house_runs = db.query(Run).filter(Run.status == "shat").all()
    today_runs = [run for run in house_runs if run.mode == "daily" and run.day == today]
    recent = sorted(runs, key=lambda run: run.finished_at or run.started_at, reverse=True)[:5]
    return {
        "player": player_dict(player),
        "best_score": best.score if best else 0,
        "best_meters": round(best.centimeters / 100, 1) if best else 0,
        "best_elapsed_ms": longest.elapsed_ms if longest else 0,
        "best_toilets": most.toilets if most else 0,
        "runs": len(runs),
        "today_label": house_today().strftime("%A") + " hallway",
        "today": _board(db, today_runs),
        "house": _board(db, house_runs),
        "recent": [
            {
                "score": run.score,
                "meters": round(run.centimeters / 100, 1),
                "toilets": run.toilets,
                "elapsed_ms": run.elapsed_ms,
                "biome": run.biome,
                "mode": run.mode,
            }
            for run in recent
        ],
    }


def finish_run(
    db: Session,
    run_id: int,
    player_id: int,
    meters: float,
    toilets: int,
    meds: int,
    rolls: int,
    hazards: int,
    elapsed_ms: int,
) -> dict:
    run = _owned(db, run_id, player_id)
    if run.status == "shat":
        return _finish_body(db, run, personal_best=False)
    if run.status != "playing":
        raise GameError("That dash already ended.")
    wall_s = (datetime.now(timezone.utc) - as_utc(run.started_at)).total_seconds()
    try:
        judged = check_finish(run.seed, meters, toilets, meds, rolls, hazards, elapsed_ms, wall_s)
    except ValueError as exc:
        raise GameError(str(exc)) from exc
    previous = (
        db.query(func.max(Run.score))
        .filter(Run.player_id == run.player_id, Run.status == "shat", Run.id != run.id)
        .scalar()
    )
    run.status = "shat"
    run.score = judged["score"]
    run.centimeters = judged["centimeters"]
    run.toilets = toilets
    run.meds = meds
    run.rolls = rolls
    run.hazards = hazards
    run.elapsed_ms = elapsed_ms
    run.biome = judged["biome_name"]
    run.finished_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(run)
    personal_best = previous is None or run.score >= previous
    return _finish_body(db, run, personal_best)


def _finish_body(db: Session, run: Run, personal_best: bool) -> dict:
    house = _board(db, db.query(Run).filter(Run.status == "shat").all())
    today_rank = None
    if run.mode == "daily" and run.day:
        day_runs = (
            db.query(Run)
            .filter(Run.status == "shat", Run.mode == "daily", Run.day == run.day)
            .all()
        )
        today_rank = _rank(_board(db, day_runs), run.player_id, run.score)
    return {
        "phrase": "You shat yourself",
        "saved": True,
        "score": run.score,
        "meters": round(run.centimeters / 100, 1),
        "toilets": run.toilets,
        "hazards": run.hazards,
        "elapsed_ms": run.elapsed_ms,
        "biome_name": run.biome,
        "mode": run.mode,
        "personal_best": personal_best,
        "house_rank": _rank(house, run.player_id, run.score),
        "today_rank": today_rank,
    }
