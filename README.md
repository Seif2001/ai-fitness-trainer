# AI Fitness Trainer

A mobile app where people train with an AI fitness trainer persona. The trainer chats with you, builds your weekly workout plan and meal plan, reminds you before gym sessions, and uses your gym's location to confirm you actually went.

```
mobile/   Expo (React Native) app for iOS and Android, Expo SDK 58 + Expo Router
backend/  Go API + Postgres: accounts, plans, chat history, gym check-ins, and the Claude calls
```

## Features

| Feature | Where |
|---|---|
| 4 AI trainer personas (Coach Maya, Sergeant Rex, Leo, Dr. Nadia), switchable any time | `backend/internal/trainer/personas.go`, `mobile/src/lib/personas.ts` |
| Onboarding: goal, experience, gym days and time, equipment, injuries, diet | `mobile/src/app/onboarding.tsx` |
| Chat with your trainer, who sees your plan, today's session, attendance and streak | `mobile/src/app/(tabs)/chat.tsx`, `mobile/src/lib/coachContext.ts` |
| Weekly workout plan on your chosen days, with a this-week attendance strip and "rebuild with feedback" | `mobile/src/app/(tabs)/plan.tsx` |
| 7-day meal plan with calories, macros, grocery list (optional) | `mobile/src/app/(tabs)/meals.tsx` |
| Reminder notifications 1 hour before each gym session, written in the trainer's voice | `mobile/src/lib/notifications.ts` |
| Gym geofence: arriving at the gym checks you in; staying 20+ minutes logs the workout, even with the app closed | `mobile/src/lib/geofence.ts` |
| "You didn't go" notification 90 minutes after a planned session ends if you never reached the gym | `mobile/src/lib/notifications.ts` |
| Manual GPS check-in button as a fallback | `mobile/src/app/(tabs)/gym.tsx` |

The phone keeps a copy of everything in AsyncStorage so the app works offline. The backend stores each user's profile, gym, plans, chat history and check-ins in Postgres. Each phone gets an anonymous account (a bearer token) the first time it talks to the API.

## How the gym check-in works

1. In the **Gym** tab, set your gym by standing in it ("use this spot") or searching an address, and pick a radius.
2. The app registers a background geofence around it (needs "Always" location permission).
3. On a gym day, you get a reminder 1 hour before your workout time.
4. When you enter the gym area, your trainer greets you and the "missed workout" notification is cancelled.
5. If you stay 20+ minutes, the day is logged as done. A quick drive-by doesn't count, and the missed-workout check is put back.
6. If you never show up, you get a "you missed it" nudge 90 minutes after your session should have ended.

## Run it

### 1. Backend (Go + Postgres)

```bash
cd backend
cp .env.example .env        # put your Claude API key in ANTHROPIC_API_KEY
docker compose up --build   # Postgres + API on http://localhost:8787
```

Get an API key at https://platform.claude.com. The backend uses `claude-opus-5-5`, with low effort for chat (fast replies) and medium effort with structured outputs for the plans. See [backend/README.md](backend/README.md) for running without Docker, tests and the full API.

### 2. Mobile app

```bash
cd mobile
npm install
cp .env.example .env      # set EXPO_PUBLIC_API_URL to http://<your computer's LAN IP>:8787
npx expo start
```

- **Expo Go** (scan the QR code) runs everything except background geofencing: chat, plans, meals, reminders and the manual check-in button all work.
- **Automatic background check-in** needs a development build, because it uses background location:
  `npx expo run:android` / `npx expo run:ios`, or `npx eas-cli@latest build --profile development`.

## Before launching publicly

- **Sign-in and rate limits.** Accounts are anonymous per phone, plus an optional shared secret (`APP_SHARED_SECRET`). Add Sign in with Apple / Google so data follows people across phones, and per-user rate limits so nobody can spend your API credits.
- **Remote push.** Reminders are scheduled locally on the phone, which works offline and needs no server. Use Expo push notifications from the server if you want trainer messages that react to things in real time.
- **Store review.** Apple and Google look closely at "Always" location. Explain the check-in feature clearly in the permission prompt (already set in `app.json`) and in your store listing.
- **Health disclaimer.** Add one in onboarding; the trainer prompts already tell users to see a professional for pain, injuries and medical conditions.
- Change `com.example.aifitnesstrainer` in `mobile/app.json` to your own bundle id.
