# AgroConnect — Architecture Decision Record (ADR) Log

CPEN 421 · Group 5 · Team AgroConnect
Format: Context → Decision → Consequences → Alternatives considered.
Quality requirements (QR) are the ones defined in Milestone 1:

| ID | Quality requirement |
|---|---|
| QR01 | Search by crop + region + availability window returns in ≤ 3 s |
| QR02 | Farmer can view listings and draft a new one offline; it syncs later |
| QR03 | Core actions work on constrained, pay-as-you-go mobile data |
| QR04 | First-time farmer lists produce in ≤ 5 min, in a local language with voice/icons |
| QR05 | Expired or stale listings are hidden from search automatically |
| QR06 | Contact details are never returned before an interest is accepted; every account has a verified phone |

| ADR | Title | Status | Milestone |
|---|---|---|---|
| 001 | Offline-first modular monolith (Option A) | Accepted | M2 |
| 002 | NestJS (TypeScript) for the AgroConnect API | Accepted | M3 |
| 003 | REST + OpenAPI 3.1, contract-first, versioned /v1 | Accepted | M3 |
| 004 | PostgreSQL 16 + PostGIS; search inside the database | Accepted | M3 |
| 005 | Phone number + SMS one-time code login | Accepted | M3 |
| 006 | Buyer web app: React single-page app on a CDN | Accepted | M3 |
| 007 | Contact shared only after an accepted interest; coarse location | Accepted | M3 |
| 008 | Offline sync: client IDs, idempotency keys, delta pulls | Proposed (final in M4) | M3 |
| 009 | Transactional outbox + Postgres job queue | Accepted | M3 |

---

## ADR-001 — Architecture style: offline-first modular monolith

- **Status:** Accepted (Week 4, Milestone 2)
- **Drivers:** QR01, QR03, QR05, QR06, hosting cost, Data Protection Act 2012 (Act 843)

**Context.** AgroConnect has two client types (a Flutter mobile app for farmers and a web app for buyers and aggregators) plus feature-phone farmers on SMS/USSD. The hardest requirements are a combined location + date + crop search in ≤ 3 s (QR01) and never leaking a farmer's phone number before they accept an offer (QR06). We are three students with a small budget, and the design must be able to grow to national scale (5 million users). We compared two options:

- **Option A — Offline-first modular monolith.** One backend service (the AgroConnect API) with internal modules, a REST API, PostgreSQL + PostGIS, and a mobile app that keeps drafts locally and syncs through an outbox.
- **Option B — Serverless, event-driven on Firebase.** No server of our own; clients read and write Cloud Firestore directly under Security Rules; Cloud Functions react to database events; a hosted search service (Typesense/Algolia) handles geo + filter search.

**Decision.** Adopt Option A. Build one backend service split into modules (Identity, Listings, Search, Interests, Notifications, Admin) behind a versioned REST/JSON API used by both clients and the SMS/USSD gateway. Store data in PostgreSQL with PostGIS. Make the Flutter app offline-first with local drafts and an outbox.

**Consequences.**
- (+) The contact-protection rule is enforced in one server-side check that we can cover with automated API tests (QR06).
- (+) Crop + region + date + radius search is a single indexed SQL query (QR01).
- (+) We control payload size: field selection, thumbnails, gzip (QR03).
- (+) Fixed, predictable hosting cost; open-source stack with low vendor lock-in.
- (–) We must build and test offline sync ourselves (QR02), see ADR-008.
- (–) We write phone-OTP login and run our own deployment.
- (–) One deployable is a single point of failure at first. Mitigation: managed PostgreSQL with daily backups, health checks, two API instances behind a load balancer before launch.

**Revisit when** search p95 exceeds 3 s under load, or one module (for example Notifications on a harvest-peak day) needs to scale on its own. Then extract that module into a separate service.

**Rejected: Option B.** It is faster to start and offline caching comes with the SDK, but search needs a second paid service whose index lags behind writes, contact protection is spread over per-document rules that are easy to get wrong, and per-read billing makes cost hard to predict as buyers browse.

---

## ADR-002 — Backend framework: NestJS (TypeScript) on Node.js 22 LTS

- **Status:** Accepted (Milestone 3)

**Context.** ADR-001 requires one backend with strong internal module boundaries, request authentication and validation, and an OpenAPI description. The web client is TypeScript.

**Decision.** Use NestJS (TypeScript) on Node.js 22 LTS. Each AgroConnect module is a NestJS module. Modules call each other only through exported service classes and each owns its own database schema.

**Consequences.**
- (+) One language for web and backend; API types are generated from the OpenAPI file and shared.
- (+) Guards (auth, roles), pipes (validation) and interceptors give one request pipeline for every endpoint.
- (+) Built-in OpenAPI generation keeps the contract and code aligned.
- (–) Node.js is single-threaded per process; CPU-heavy work (image thumbnails) goes to the background worker (ADR-009).

**Alternatives.** Django + Django REST Framework (mature, but a second language for the team); Spring Boot (robust but heavy for a three-person team and slower to iterate).

---

## ADR-003 — API style: REST + OpenAPI 3.1, contract-first, versioned /v1

- **Status:** Accepted (Milestone 3)

**Context.** Three kinds of client call the backend: the Flutter app, the web app and the SMS/USSD gateway. Mobile users pay for every kilobyte (QR03) and lose connectivity (QR02).

**Decision.** A REST API over HTTPS, described first in an OpenAPI 3.1 file (`agroconnect-api-v0.1.yaml`) that is the source of truth. Conventions: `/v1` path versioning; JSON + gzip; Bearer JWT auth; cursor pagination (max 50); `fields=` partial responses; ETag / If-None-Match caching; `Idempotency-Key` on every POST; `If-Match` on PATCH; RFC 9457 problem+json errors with a stable `code`; money as integer pesewas; ISO 8601 UTC times.

**Consequences.**
- (+) Simple to call from all three clients, easy to cache, easy to test with standard tools.
- (+) Partial responses and 304 responses keep data use low (QR03); idempotency makes offline retries safe (QR02).
- (–) Some screens need more than one request; we accept this at our scale and can add a combined endpoint later.

**Alternatives.** GraphQL (flexible queries, but harder HTTP caching, larger client library and harder per-field privacy rules); gRPC (efficient, but poor browser and USSD gateway support).

---

## ADR-004 — Data and search: PostgreSQL 16 + PostGIS, search inside the database

- **Status:** Accepted (Milestone 3)

**Context.** Buyers search by crop, region, availability window and distance (QR01). Accepting an interest must update the interest and the listing consistently. Listings must disappear when expired (QR05).

**Decision.** Use managed PostgreSQL 16 with the PostGIS extension. Search runs in the database: a GiST index on the listing location and a B-tree index on `(crop, status, available_to)`. Every search filters `status = 'active' AND available_to >= today`. A schema per module (identity, listings, interests, notifications, admin).

**Consequences.**
- (+) One query answers the full search; no second system to keep in sync.
- (+) ACID transactions for accept-interest and the outbox (ADR-009).
- (–) Full-text and fuzzy search are basic; acceptable for a crop list.
- (–) At very large scale search load competes with writes. Mitigation: a read replica for search first; a dedicated search engine later.

**Revisit when** active listings pass about 1 million or search p95 exceeds 3 s with a read replica.

**Alternatives.** MongoDB (geo queries exist, but weaker joins and multi-document transactions); Elasticsearch/OpenSearch (excellent search, but a second cluster to run and pay for now).

---

## ADR-005 — Identity: phone number + SMS one-time code, no passwords

- **Status:** Accepted (Milestone 3)

**Context.** Most farmers have a phone number but many have no email and find passwords hard to manage (QR04). QR06 requires every account to have a verified phone number.

**Decision.** Users sign in with their phone number and a 6-digit code sent by SMS. The code is valid for 5 minutes, with at most 5 attempts before a 15-minute lock. On success the API returns a 15-minute access token (JWT with user id and role) and a 30-day refresh token that is rotated on every use and stored only as a hash; reusing an old refresh token revokes all of the user's tokens. Admin sign-in requires a second step.

**Consequences.**
- (+) Nothing to remember; the phone number is verified by design.
- (–) Each login costs an SMS and is exposed to SMS-pumping fraud. Mitigation: per-number and per-IP limits, CAPTCHA on the web, daily SMS budget alarm (threat T9).
- (–) SIM-swap risk. Mitigation: new-device login alerts and admin account freeze (threat T2).

**Alternatives.** Email + password (excludes many farmers); Firebase Authentication (works well but adds the vendor lock-in rejected in ADR-001).

---

## ADR-006 — Web client: React + Vite single-page app on a CDN

- **Status:** Accepted (Milestone 3)

**Context.** Buyers, aggregators and admins use the web app, mainly from offices with stable internet but also from phones in markets. They filter and compare many listings. Listings are only visible to signed-in, verified buyers (QR06).

**Decision.** A React 18 + Vite single-page app in TypeScript, deployed as static files to a CDN. TanStack Query for data fetching, caching and retries; Zod for form validation; responsive layout down to 360 px; WCAG 2.1 AA; English first with Twi added through an i18n library. Performance budget: ≤ 200 KB of JavaScript (gzip) on first load, largest contentful paint ≤ 2.5 s on a 4G phone, search to results ≤ 3 s.

**Consequences.**
- (+) Static hosting is nearly free and scales automatically.
- (+) Shares generated API types with the backend (ADR-002, ADR-003).
- (–) First load needs JavaScript; we keep within the budget with route-based code splitting.

**Alternatives.** Next.js with server rendering (search-engine indexing is not needed because listings sit behind login, and it adds a Node server to run and pay for); Flutter Web (code sharing with mobile, but a large first download).

---

## ADR-007 — Privacy: contact shared only after an accepted interest; coarse location

- **Status:** Accepted (Milestone 3)

**Context.** Farmers share personal phone numbers and farm locations, protected under Act 843 (collect the minimum, state the purpose, secure it). Scraping phone numbers from a marketplace is a known abuse (threat T6).

**Decision.**
1. Listing and search responses never contain phone numbers or exact coordinates. They show the farmer's first name and initial, the district and a distance rounded to whole kilometres.
2. A verified buyer expresses interest; the farmer accepts or declines.
3. Only after acceptance does `GET /v1/interests/{id}/contact` return the phone number and pickup point, and only to the two parties. Otherwise it returns 403 `contact_not_shared`.
4. Every contact read and interest state change is written to an append-only audit log.
5. Personal data is kept only while the account is active plus 12 months; users can request deletion.

**Consequences.**
- (+) Directly satisfies QR06 and Act 843's minimum-data principle; testable with automated API tests.
- (–) One extra step before a buyer can call a farmer. Accepted: it also lets farmers choose buyers.

**Alternatives.** Showing phone numbers to all verified buyers (simpler, but enables scraping); in-app chat only (no phone sharing, but more to build and harder for low-literacy users).

---

## ADR-008 — Offline sync: client-generated IDs, idempotency keys, delta pulls

- **Status:** Proposed (to be finalised with the mobile design in Milestone 4)

**Context.** Farmers often have no signal when they want to list produce (QR02), and retries over poor networks can create duplicates.

**Decision (proposed).** The app stores drafts in local SQLite with a UUID generated on the phone. Changes go into an outbox and are sent when online, each POST with an `Idempotency-Key`; the server stores the first result for 48 hours and returns it for repeats. Retries back off from 5 s to 10 min. The app pulls changes with `GET /v1/me/listings?updated_since=…`. Conflict rules: edits send `If-Match` and receive 412 if the server version changed; server-side states (sold, expired, hidden) always win; other field edits use last-write-wins and the farmer is shown the result. Photos are compressed to ≤ 150 KB on the phone.

**Consequences.**
- (+) No duplicates, small sync payloads (QR03), works on any HTTP stack.
- (–) More client code to test; we will test with the network switched off and on (Milestone 6).

**Alternatives.** Firestore/Couchbase-style sync SDKs (rejected with ADR-001); CRDTs (more than a single-owner listing needs).

---

## ADR-009 — Background work: transactional outbox + Postgres job queue (pg-boss)

- **Status:** Accepted (Milestone 3)

**Context.** Several actions trigger side effects: notify a farmer of a new interest by push and SMS, notify a buyer of acceptance, expire listings (QR05), make thumbnails. A side effect must not be lost if the process crashes, and must not happen for a change that rolled back.

**Decision.** Write an event row to an outbox table in the same database transaction as the change. A background worker (same codebase, separate process) reads the outbox and runs jobs through pg-boss, a job queue that lives in PostgreSQL, with retries and back-off. A scheduled job expires listings every 15 minutes.

**Consequences.**
- (+) Reliable side effects with no extra infrastructure.
- (–) The queue shares database capacity. Revisit when notification volume (for example a harvest-peak day) needs to scale independently; then move to a managed message broker and extract the Notifications module.

**Alternatives.** RabbitMQ or Kafka (more to run and pay for now); sending SMS directly inside the request (lost on crash, slows responses).
