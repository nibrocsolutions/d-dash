"""Backup and restore. There is no password. Keep this on the home network."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Player, Run

router = APIRouter(prefix="/api/admin")


class ImportBody(BaseModel):
    players: list[dict] = Field(default_factory=list)
    runs: list[dict] = Field(default_factory=list)


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.isoformat()


def _parse_dt(value) -> datetime | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        parsed = value
    else:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed


@router.get("/summary")
def summary(db: Session = Depends(get_db)) -> dict:
    return {
        "players": db.query(Player).count(),
        "runs": db.query(Run).count(),
    }


@router.get("/export")
def export_backup(db: Session = Depends(get_db)) -> dict:
    return {
        "players": [
            {"id": player.id, "name": player.name, "created_at": _iso(player.created_at)}
            for player in db.query(Player).order_by(Player.id)
        ],
        "runs": [
            {
                "id": run.id,
                "player_id": run.player_id,
                "mode": run.mode,
                "seed": run.seed,
                "status": run.status,
                "score": run.score,
                "centimeters": run.centimeters,
                "toilets": run.toilets,
                "meds": run.meds,
                "rolls": run.rolls,
                "hazards": run.hazards,
                "elapsed_ms": run.elapsed_ms,
                "biome": run.biome,
                "day": run.day,
                "chunks_issued": run.chunks_issued,
                "started_at": _iso(run.started_at),
                "finished_at": _iso(run.finished_at),
            }
            for run in db.query(Run).order_by(Run.id)
        ],
    }


@router.post("/import")
def import_backup(body: ImportBody, db: Session = Depends(get_db)) -> dict:
    if len(body.players) > 500 or len(body.runs) > 5000:
        raise HTTPException(status_code=400, detail="That backup is too big for this house.")
    try:
        db.query(Run).delete()
        db.query(Player).delete()
        for item in body.players:
            db.add(
                Player(
                    id=int(item["id"]),
                    name=str(item["name"])[:16],
                    created_at=_parse_dt(item.get("created_at")) or datetime.now(timezone.utc),
                )
            )
        for item in body.runs:
            status = str(item.get("status", "abandoned"))[:16]
            if status not in ("playing", "shat", "abandoned"):
                status = "abandoned"
            mode = str(item.get("mode", "free"))[:16]
            if mode not in ("daily", "free"):
                mode = "free"
            db.add(
                Run(
                    id=int(item["id"]),
                    player_id=int(item["player_id"]),
                    mode=mode,
                    seed=int(item["seed"]) & 0x7FFFFFFF,
                    status=status,
                    score=int(item.get("score", 0)),
                    centimeters=int(item.get("centimeters", 0)),
                    toilets=int(item.get("toilets", 0)),
                    meds=int(item.get("meds", 0)),
                    rolls=int(item.get("rolls", 0)),
                    hazards=int(item.get("hazards", 0)),
                    elapsed_ms=int(item.get("elapsed_ms", 0)),
                    biome=str(item.get("biome", ""))[:40],
                    day=str(item.get("day", ""))[:10],
                    chunks_issued=int(item.get("chunks_issued", 0)),
                    started_at=_parse_dt(item.get("started_at")) or datetime.now(timezone.utc),
                    finished_at=_parse_dt(item.get("finished_at")),
                )
            )
        db.commit()
    except (KeyError, TypeError, ValueError) as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail="That backup could not be read.") from exc
    return summary(db)
