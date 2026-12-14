# Diarrhea Dash 2

A phone hallway sprint. Make the toilet before the gut meter does. If the meter wins, the run ends the way the first Dash ended: **You shat yourself.**

Built the same way as Meow: one Python container, SQLite on a Docker volume, and a page served by that same container. Open it in the phone's browser. There is no app store install.

Dash 2 listens on **port 8096**. The other apps already use 8000 (government-tracker), 8081 (math-facts and trip-planner), 8083 (health-tracker), 8085 (wifi-monitor), 8088 (kinney-aviation), 8092 (dolf-tracker), and 8094 (meow).

## Quick start (Raspberry Pi or any Docker host)

```bash
git clone https://github.com/nibrocsolutions/d-dash.git
cd d-dash
docker compose up -d --build
```

On the phone, join the same Wi-Fi as the Pi and open `http://<pi-ip>:8096`.

Add it to the home screen (Safari: Share → Add to Home Screen, Chrome: menu → Add to Home screen) and it opens like an app.

### Useful commands

```bash
docker compose logs -f
git pull && docker compose up -d --build
docker compose down
```

`docker compose down` keeps the `ddash-data` volume. Add `-v` only when you mean to erase the runners and the scores.

## What you can do

- Sprint **today's hallway**. Everyone in the house gets the same course until midnight Eastern, and the board keeps each runner's best.
- Sprint a **free hallway**. Every run is a new seed.
- Swipe, or tap the arrows, to change lanes. Doors, puddles, and burritos feed the gut meter. The pink bottle brings it down.
- Reach a glowing stall in the right lane. The meter dumps, the score jumps, and the next biome is meaner.
- Hit **CLENCH** to freeze the meter for a moment. It has a cooldown.
- Miss the meter and the run ends. Score is distance plus a fat bonus for every toilet you actually reached.
- Keep a separate record for each name. The phone remembers which name you picked.
- Open `http://<pi-ip>:8096/admin` to download a backup or replace the database from one.

## Local development

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
mkdir -p data
DATA_DIR=./data uvicorn app.main:app --reload --host 0.0.0.0 --port 8096
```

Tests:

```bash
pytest
```

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| GET, POST | `/api/players` | Names on this Pi |
| PATCH, DELETE | `/api/players/{id}` | Rename or remove a runner |
| GET | `/api/home?player_id=` | Records, today's board, the house board |
| POST | `/api/runs` | Start today's hallway (`daily`) or a free one (`free`) |
| GET | `/api/runs/{id}?player_id=` | Status of a dash |
| POST | `/api/runs/{id}/chunks` | The next stretch of the seeded hallway |
| POST | `/api/runs/{id}/finish` | Score the run. The server checks the clock and the course |
| GET | `/api/admin/summary` | Counts |
| GET | `/api/admin/export` | Full backup |
| POST | `/api/admin/import` | Replace the database from that backup |

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATA_DIR` | `./data` locally, `/data` in Docker | SQLite directory |
| `PORT` | `8096` | HTTP port |
| `DATABASE_URL` | `sqlite:///{DATA_DIR}/ddash.db` | Override the database |
| `DAILY_TZ` | `America/New_York` | Which midnight rolls today's hallway |
| `TZ` | `America/New_York` in Docker | Clock inside the container |

## Notes

- Anyone who can open the address can play, and anyone who can open `/admin` can export or replace the whole database. Keep it on your home network. Do not forward port 8096 to the internet.
- The phone has to reach the Pi. On the same Wi-Fi, use the Pi's address. Away from home, use a VPN you already trust.
- Scores live in SQLite on the Pi. The phone only remembers the runner name and whether sound is on.
- The page does not load fonts or courses from the internet. After the container is built, a round can be played with the Pi offline.
- The image is the multi-arch `python:3.12-slim` image, so it runs on a 64-bit Raspberry Pi and on a normal PC.

## Project layout

```
├── Dockerfile
├── docker-compose.yml
├── app/
│   ├── main.py
│   ├── course.py
│   ├── game.py
│   ├── api/routes.py
│   └── static/
└── tests/
```
