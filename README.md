# AgroConnect

A direct farm-to-buyer marketplace for Ghanaian smallholder farmers. Farmers list produce from a mobile app that works offline. Buyers find it on a web app and send an offer. Contact details are shared only after the farmer accepts. Access by SMS/USSD is planned.

Group work for Mobile and Web Software Design and Architecture (CPEN 421).

## Status

Working demo: API, buyer and admin web app, and farmer app. See [Not built yet](#not-built-yet).

## Stack

| Part | Technology |
|---|---|
| API | NestJS (TypeScript), Node.js 22 or newer |
| Database | PostgreSQL with PostGIS (embedded PGlite for the demo) |
| Farmer app | Flutter |
| Buyer and admin web app | React 18 with Vite |
| API contract | REST, OpenAPI 3.1 |

## Folders

| Folder | What it is |
| --- | --- |
| `api/` | Backend: NestJS modular monolith, PostgreSQL + PostGIS (ADR-001, 002, 004) |
| `web/` | Buyer and admin web app: React + Vite (ADR-006) |
| `mobile/` | Farmer app: Flutter, offline-first with a SQLite outbox (ADR-008) |
| `tools/crop_art.py` | Draws the crop pictures used by both apps |
| `docs/` | API contract v0.1 and the decision log |

## Run it

You need Node 22 or newer. For the mobile app you also need Flutter, the Android SDK and JDK 21.

**1. API** (http://localhost:3000)

    cd api
    npm install
    npm start

With no `DATABASE_URL`, the API runs PostgreSQL + PostGIS inside Node (PGlite) and keeps its data in `api/data`. The first start can take up to a minute. To use a real server, set `DATABASE_URL`. Stop the API and delete `api/data` to reset the demo.

**2. Web app** (http://localhost:5173)

    cd web
    npm install
    npm run dev

**3. Farmer app.** Turn on USB debugging, connect the phone, then:

    adb reverse tcp:3000 tcp:3000
    cd mobile
    flutter run

`adb reverse` lets the phone reach the API on the laptop over the USB cable. It is in `%LOCALAPPDATA%\Android\Sdk\platform-tools`.

## Demo accounts

All people and produce are invented. No SMS is sent: the sign-in code appears on screen.

| Phone | Who |
| --- | --- |
| 020 000 0010 | Akosua Mensah, farmer (mobile app) |
| 020 000 0002 | Kofi Asante, verified buyer (web) |
| 020 000 0003 | Efua Owusu, buyer waiting for approval (web) |
| 020 000 0001 | Administrator (web). Passphrase: `demo-admin` |

A number can ask for 3 codes in 15 minutes.

## Demo script

1. Phone: sign in as Akosua. Stop the connection with `adb reverse --remove-all`.
2. Phone: tap **Sell produce** and finish the five steps. The listing says **Waiting to send**.
3. Restore it with `adb reverse tcp:3000 tcp:3000`. The listing changes to **On sale**.
4. Web: sign in as Kofi, find the listing and send an offer. No phone number is shown.
5. Phone: open **Offers** and accept.
6. Web: **My offers** now has **Show contact**.

Airplane mode alone does not cut the connection while the USB cable is carrying it.

## Tests

    cd api && npm test
    cd mobile && flutter test

With the API running, set `LIVE_API=http://127.0.0.1:3000` to also test sync against it.

## Not built yet

- Real SMS and push delivery. Messages are queued and marked as sent.
- SMS/USSD access, listing photos, voice prompts, translated screens, GPS location (the farmer picks a region).
- Reporting users, uploading buyer proof, account deletion, changing phone number.
- ETag caching on reads (`If-None-Match`).

## Differences from the design documents

- The job queue is a simple outbox worker, not pg-boss (ADR-009).
- `GET /v1/me/notifications`, `consent`, `display_name` and `second_factor` are additions to contract v0.1.
- The admin second step is one shared passphrase. A real launch needs a code per person.
- The refresh token is in the app's private SQLite file. A real launch should use the Android Keystore.
