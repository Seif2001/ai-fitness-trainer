# Backend (Go + Postgres)

The API the Expo app talks to. It stores each user's profile, gym, plans, chat and gym check-ins in Postgres, and calls Claude (`claude-opus-5-5`) to write plans, chat replies and notification lines in the trainer's voice.

```
cmd/api/              main: config, migrations on start, HTTP server
internal/db/          Postgres pool + embedded SQL migrations (migrations/*.sql)
internal/store/       all SQL queries
internal/httpapi/     routes, auth, validation, error mapping
internal/trainer/     Claude calls, prompts, personas, plan types
```

Stack: Go 1.25 standard library router, [pgx](https://github.com/jackc/pgx) for Postgres, the official [Anthropic Go SDK](https://github.com/anthropics/anthropic-sdk-go). No ORM, no framework.

## Run it

With Docker (Postgres and the API together):

```bash
cd backend
cp .env.example .env        # put your Claude API key in ANTHROPIC_API_KEY
docker compose up --build   # API on http://localhost:8787
```

Without Docker (Go 1.25+ and a Postgres you already run):

```bash
cd backend
docker compose up -d db     # or point DATABASE_URL at your own Postgres
export ANTHROPIC_API_KEY=... DATABASE_URL=postgres://fitness:fitness@localhost:5432/fitness?sslmode=disable
go run ./cmd/api
```

Migrations run automatically on start.

## Tests

```bash
go test ./...                                             # unit tests (fake Claude server)
TEST_DATABASE_URL=postgres://... go test ./internal/httpapi  # end-to-end against a real, empty Postgres
```

## API

Every `/v1` route except `auth/device` and `personas` needs `Authorization: Bearer <token>`.

| Route | What it does |
|---|---|
| `POST /v1/auth/device` | Creates an anonymous account for this phone, returns `{userId, token}`. Send `x-app-secret` if `APP_SHARED_SECRET` is set. |
| `GET /v1/personas` | The four trainers |
| `GET` / `PUT` / `DELETE /v1/me` | Read, update (`{personaId?, profile?}`) or delete the account and all its data |
| `PUT` / `DELETE /v1/me/gym` | Save or remove the gym: `{name, latitude, longitude, radius}` (radius 50 to 1000 m) |
| `POST /v1/workout-plan` | Generates and saves a weekly plan. Body: `{personaId?, profile?, feedback?}` |
| `GET /v1/workout-plan` | The latest saved plan |
| `POST` / `GET /v1/meal-plan` | Same, for the 7-day meal plan |
| `POST /v1/nudges` | Generates notification lines in the trainer's voice |
| `POST /v1/chat` | `{message, context?, personaId?, profile?}` returns `{reply}`. The server keeps the history and sends the last 40 messages to Claude. |
| `GET` / `DELETE /v1/chat` | Read or clear the chat history |
| `POST /v1/check-ins` | `{checkIns: [{day: "YYYY-MM-DD", at, latitude?, longitude?}]}`. One per day, resending is safe. A check-in is `verified` when its position is inside the gym radius. |
| `GET /v1/check-ins?since=YYYY-MM-DD` | Check-ins since a date (default: last 90 days) |

Errors are `{"error": "..."}`: 400 bad input, 401 bad token, 404 nothing saved yet, 422 the trainer declined the request, 503 Claude is busy, 502 Claude failed.

The Claude calls turn on server-side fallback (`fallbacks: "default"`), so a request Claude's safety checks decline is retried on Anthropic's recommended fallback model before the API returns 422.

## Next steps

- Sign in with Apple / Google, attached to the same `users` row, so data follows people across phones.
- Per-user rate limits on the AI routes.
- Send push notifications from the server (Expo push) instead of only scheduling them on the phone.
