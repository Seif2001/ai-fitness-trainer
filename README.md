# AI Fitness Trainer

A mobile app where people train with an AI fitness trainer persona. The trainer chats with you, builds your weekly workout plan and meal plan, reminds you before gym sessions, and uses your gym's location to confirm you actually went.

```
mobile/   Expo (React Native) app for iOS and Android, Expo SDK 58 + Expo Router
server/   Small Node/Express API that talks to Claude (keeps the API key off the phone)
```

## Features

| Feature | Where |
|---|---|
| 4 AI trainer personas (Coach Maya, Sergeant Rex, Leo, Dr. Nadia), switchable any time | `server/src/personas.ts`, `mobile/src/lib/personas.ts` |
| Onboarding: goal, experience, gym days and time, equipment, injuries, diet | `mobile/src/app/onboarding.tsx` |
| Chat with your trainer, who sees your plan, today's session, attendance and streak | `mobile/src/app/(tabs)/chat.tsx`, `mobile/src/lib/coachContext.ts` |
| Weekly workout plan on your chosen days, with a this-week attendance strip and "rebuild with feedback" | `mobile/src/app/(tabs)/plan.tsx` |
| 7-day meal plan with calories, macros, grocery list (optional) | `mobile/src/app/(tabs)/meals.tsx` |
| Reminder notifications 1 hour before each gym session, written in the trainer's voice | `mobile/src/lib/notifications.ts` |
| Gym geofence: arriving at the gym checks you in; staying 20+ minutes logs the workout, even with the app closed | `mobile/src/lib/geofence.ts` |
| "You didn't go" notification 90 minutes after a planned session ends if you never reached the gym | `mobile/src/lib/notifications.ts` |
| Manual GPS check-in button as a fallback | `mobile/src/app/(tabs)/gym.tsx` |

All user data (profile, plans, chat, check-ins) is stored on the phone with AsyncStorage. The server is stateless.

## How the gym check-in works

1. In the **Gym** tab, set your gym by standing in it ("use this spot") or searching an address, and pick a radius.
2. The app registers a background geofence around it (needs "Always" location permission).
3. On a gym day, you get a reminder 1 hour before your workout time.
4. When you enter the gym area, your trainer greets you and the "missed workout" notification is cancelled.
5. If you stay 20+ minutes, the day is logged as done. A quick drive-by doesn't count, and the missed-workout check is put back.
6. If you never show up, you get a "you missed it" nudge 90 minutes after your session should have ended.

## Run it

### 1. API server

```bash
cd server
npm install
cp .env.example .env      # then put your Claude API key in ANTHROPIC_API_KEY
npm run dev               # http://localhost:8787
```

Get an API key at https://platform.claude.com. The server uses `claude-opus-5-5`, with lower effort for chat (fast replies) and medium effort with structured outputs for the plans.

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

- **Auth and accounts.** The API only has an optional shared secret (`APP_SHARED_SECRET`). Add real user accounts and per-user rate limits before release so nobody can spend your API credits.
- **Cloud sync.** Data lives on the phone only. Add a database if users should keep data across devices.
- **Remote push.** Reminders are scheduled locally on the phone, which works offline and needs no server. Use Expo push notifications from the server if you want trainer messages that react to things in real time.
- **Store review.** Apple and Google look closely at "Always" location. Explain the check-in feature clearly in the permission prompt (already set in `app.json`) and in your store listing.
- **Health disclaimer.** Add one in onboarding; the trainer prompts already tell users to see a professional for pain, injuries and medical conditions.
- Change `com.example.aifitnesstrainer` in `mobile/app.json` to your own bundle id.
