from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.game import (
    GameError,
    create_player,
    delete_player,
    finish_run,
    get_run,
    home_payload,
    list_players,
    rename_player,
    start_run,
    take_chunk,
)

router = APIRouter(prefix="/api")


class PlayerBody(BaseModel):
    name: str = Field(min_length=1, max_length=40)


class StartBody(BaseModel):
    player_id: int
    mode: str


class ChunkBody(BaseModel):
    player_id: int
    index: int = Field(ge=0, le=400)


class FinishBody(BaseModel):
    player_id: int
    meters: float = Field(ge=0, le=20000)
    toilets: int = Field(ge=0, le=400)
    meds: int = Field(ge=0, le=400)
    rolls: int = Field(ge=0, le=400)
    hazards: int = Field(ge=0, le=800)
    elapsed_ms: int = Field(ge=0, le=3_600_000)


def _call(action):
    try:
        return action()
    except GameError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.message) from exc


@router.get("/health")
def health() -> dict:
    return {"ok": True, "app": "Diarrhea Dash 2"}


@router.get("/players")
def get_players(db: Session = Depends(get_db)) -> list[dict]:
    return list_players(db)


@router.post("/players")
def post_player(body: PlayerBody, db: Session = Depends(get_db)) -> dict:
    return _call(lambda: create_player(db, body.name))


@router.patch("/players/{player_id}")
def patch_player(player_id: int, body: PlayerBody, db: Session = Depends(get_db)) -> dict:
    return _call(lambda: rename_player(db, player_id, body.name))


@router.delete("/players/{player_id}")
def remove_player(player_id: int, db: Session = Depends(get_db)) -> dict:
    _call(lambda: delete_player(db, player_id))
    return {"ok": True}


@router.get("/home")
def get_home(player_id: int, db: Session = Depends(get_db)) -> dict:
    return _call(lambda: home_payload(db, player_id))


@router.post("/runs")
def post_run(body: StartBody, db: Session = Depends(get_db)) -> dict:
    return _call(lambda: start_run(db, body.player_id, body.mode))


@router.get("/runs/{run_id}")
def read_run(run_id: int, player_id: int, db: Session = Depends(get_db)) -> dict:
    return _call(lambda: get_run(db, run_id, player_id))


@router.post("/runs/{run_id}/chunks")
def post_chunk(run_id: int, body: ChunkBody, db: Session = Depends(get_db)) -> dict:
    return _call(lambda: take_chunk(db, run_id, body.player_id, body.index))


@router.post("/runs/{run_id}/finish")
def post_finish(run_id: int, body: FinishBody, db: Session = Depends(get_db)) -> dict:
    return _call(
        lambda: finish_run(
            db,
            run_id,
            body.player_id,
            body.meters,
            body.toilets,
            body.meds,
            body.rolls,
            body.hazards,
            body.elapsed_ms,
        )
    )
