from datetime import datetime, timedelta, timezone
from pathlib import Path


def _player(client, name="Ada"):
    response = client.post("/api/players", json={"name": name})
    assert response.status_code == 200, response.text
    return response.json()


def _rewind(run_id, seconds):
    from app.database import SessionLocal
    from app.models import Run

    db = SessionLocal()
    run = db.get(Run, run_id)
    run.started_at = datetime.now(timezone.utc) - timedelta(seconds=seconds)
    db.commit()
    db.close()


def test_health_and_page(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json() == {"ok": True, "app": "Diarrhea Dash 2"}
    page = client.get("/")
    assert page.status_code == 200
    assert "Diarrhea Dash 2" in page.text
    assert "app.js?v=" in page.text
    admin = client.get("/admin")
    assert admin.status_code == 200


def test_client_matches_server_score_and_biomes():
    from app.course import BIOMES

    js = Path("app/static/js/app.js").read_text(encoding="utf-8")
    assert "You shat yourself" in js
    for name, value in (
        ("METER_POINTS", 10),
        ("TOILET_POINTS", 750),
        ("MED_POINTS", 40),
        ("TP_POINTS", 25),
        ("HAZARD_POINTS", 30),
    ):
        assert f"const {name} = {value};" in js
    for biome in BIOMES:
        assert biome["id"] in js
    font = Path("app/static/fonts/lilita-one-latin.woff2")
    assert font.read_bytes()[:4] == b"wOF2"


def test_names_are_unique_and_short(client):
    created = _player(client, "  Ada  ")
    assert created["name"] == "Ada"
    again = client.post("/api/players", json={"name": "ada"})
    assert again.status_code == 409
    blank = client.post("/api/players", json={"name": "   "})
    assert blank.status_code == 400
    renamed = client.patch(f"/api/players/{created['id']}", json={"name": "Ada B"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Ada B"


def test_finish_saves_the_phrase_and_ranks_the_house(client):
    ada = _player(client, "Ada")
    bo = _player(client, "Bo")
    run = client.post("/api/runs", json={"player_id": ada["id"], "mode": "free"}).json()
    toilet = next(ent for ent in run["chunk"]["entities"] if ent["kind"] == "toilet")
    meters = float(toilet["at_m"])
    elapsed = int(meters / 8 * 1000)
    _rewind(run["id"], elapsed / 1000 + 2)
    finished = client.post(
        f"/api/runs/{run['id']}/finish",
        json={
            "player_id": ada["id"],
            "meters": meters,
            "toilets": 1,
            "meds": 0,
            "rolls": 0,
            "hazards": 0,
            "elapsed_ms": elapsed,
        },
    )
    assert finished.status_code == 200, finished.text
    body = finished.json()
    assert body["phrase"] == "You shat yourself"
    assert body["saved"] is True
    assert body["personal_best"] is True
    assert body["house_rank"] == 1
    assert body["toilets"] == 1
    assert body["score"] == int(round(meters * 10)) + 750

    _rewind_and_score(client, bo["id"], meters=40, toilets=0, elapsed_ms=8000)
    home = client.get("/api/home", params={"player_id": ada["id"]})
    assert home.status_code == 200
    board = home.json()["house"]
    assert [row["name"] for row in board] == ["Ada", "Bo"]
    assert board[0]["score"] > board[1]["score"]


def _rewind_and_score(client, player_id, meters, toilets, elapsed_ms):
    run = client.post("/api/runs", json={"player_id": player_id, "mode": "free"}).json()
    _rewind(run["id"], elapsed_ms / 1000 + 2)
    response = client.post(
        f"/api/runs/{run['id']}/finish",
        json={
            "player_id": player_id,
            "meters": meters,
            "toilets": toilets,
            "meds": 0,
            "rolls": 0,
            "hazards": 0,
            "elapsed_ms": elapsed_ms,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_a_sprint_cannot_outrun_the_clock(client):
    ada = _player(client)
    run = client.post("/api/runs", json={"player_id": ada["id"], "mode": "free"}).json()
    response = client.post(
        f"/api/runs/{run['id']}/finish",
        json={
            "player_id": ada["id"],
            "meters": 90,
            "toilets": 0,
            "meds": 0,
            "rolls": 0,
            "hazards": 0,
            "elapsed_ms": 20000,
        },
    )
    assert response.status_code == 400


def test_chunks_follow_the_seed_and_a_new_run_abandons_the_old(client):
    from app.course import generate_chunk

    ada = _player(client)
    first = client.post("/api/runs", json={"player_id": ada["id"], "mode": "free"}).json()
    nxt = client.post(
        f"/api/runs/{first['id']}/chunks",
        json={"player_id": ada["id"], "index": 1},
    )
    assert nxt.status_code == 200
    assert nxt.json() == generate_chunk(first["seed"], 1)
    again = client.post(
        f"/api/runs/{first['id']}/chunks",
        json={"player_id": ada["id"], "index": 1},
    )
    assert again.json() == nxt.json()
    second = client.post("/api/runs", json={"player_id": ada["id"], "mode": "free"}).json()
    assert second["id"] != first["id"]
    abandoned = client.get("/api/runs/" + str(first["id"]), params={"player_id": ada["id"]})
    assert abandoned.json()["status"] == "abandoned"


def test_todays_hallway_is_the_same_for_the_house(client):
    ada = _player(client, "Ada")
    bo = _player(client, "Bo")
    first = client.post("/api/runs", json={"player_id": ada["id"], "mode": "daily"}).json()
    second = client.post("/api/runs", json={"player_id": bo["id"], "mode": "daily"}).json()
    assert first["seed"] == second["seed"]
    assert first["chunk"] == second["chunk"]
    assert first["day"] == second["day"]


def test_backup_roundtrip(client):
    ada = _player(client, "Ada")
    _rewind_and_score(client, ada["id"], meters=30, toilets=0, elapsed_ms=6000)
    exported = client.get("/api/admin/export")
    assert exported.status_code == 200
    payload = exported.json()
    assert payload["players"][0]["name"] == "Ada"
    assert payload["runs"][0]["status"] == "shat"
    wiped = client.delete(f"/api/players/{ada['id']}")
    assert wiped.status_code == 200
    restored = client.post("/api/admin/import", json=payload)
    assert restored.status_code == 200
    assert restored.json()["players"] == 1
    home = client.get("/api/home", params={"player_id": ada["id"]})
    assert home.status_code == 200
    assert home.json()["best_score"] > 0
