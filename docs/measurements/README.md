# Milestone 6: measured results

Measured on 23 December 2026 on one laptop (AMD Ryzen 5 5600U, 8 GB RAM, Windows 11, Node 24).

| Requirement | Target | Result | Verdict |
| --- | --- | --- | --- |
| QR01 Search responsiveness | p95 of 3 s or less with 50,000 listings | 13 ms for one buyer, 644 ms with 50 buyers searching at once | Met on the laptop |
| QR02 Offline listing preparation | Every offline draft reaches the server once | 600 of 600 drafts arrived, 0 duplicates, 0 lost | Met |
| QR06 Contact protection | No contact details before an offer is accepted | 0 leaks in the 6 buyer replies checked | Met for those replies |

## 1. Search speed (QR01)

**Method.** 50,000 active listings from 5,000 invented farmers across 10 crops and 16 regions. Simulated buyers call the real API over HTTP from a separate thread, and each asks again as soon as it gets an answer. Times cover the whole request, including waiting in line. The first 20 requests are a warm-up and are not counted. There were no errors.

Time in milliseconds, before and after adding one index:

| Search | Buyers at once | Requests | p50 before | p95 before | p50 after | p95 after |
| --- | --- | --- | --- | --- | --- | --- |
| Crop + region + dates (QR01) | 1 | 100 | 12 | 15 | 11 | 13 |
| Crop + distance + dates | 1 | 100 | 15 | 29 | 15 | 30 |
| Cheapest of one crop | 1 | 100 | 17 | 17 | 17 | 17 |
| No filters, newest first | 1 | 100 | 91 | 98 | 6 | 8 |
| Mix of all four | 10 | 300 | 309 | 597 | 119 | 164 |
| Mix of all four | 25 | 300 | 802 | 1146 | 293 | 350 |
| Mix of all four | 50 | 300 | 1645 | 2019 | 581 | 644 |

**What we learned.** The target was met from the start, but the page every buyer opens first (no filters) was the slowest, because the database sorted all 50,000 listings. The index `listings_newest` cut its p95 from 98 ms to 8 ms, and searches handled per second with 50 buyers rose from 29 to 83. The cost is one more index to update on every new listing.

## 2. Offline sync (QR02)

**Method.** The farmer app's real storage and sync code sent 200 offline drafts to the real API three times, over a connection that loses a share of the create requests on the way out and the same share of replies on the way back. The app was closed and reopened every 25 rounds. The waiting time between retries was skipped; the retries were not.

| Lost each way | Requests sent | Lost before the server | Saved, but reply lost | App restarts | On server | Duplicates | Missing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0% | 200 | 0 | 0 | 0 | 200 | 0 | 0 |
| 30% | 426 | 124 | 102 | 9 | 200 | 0 | 0 |
| 60% | 1,279 | 793 | 286 | 43 | 200 | 0 | 0 |

**What we learned.** "Saved, but reply lost" is where duplicates come from: the server has the listing but the phone does not know, so it sends it again. That happened 388 times without one duplicate. Two rules protect against it: the server remembers each `Idempotency-Key`, and the listing ID is made on the phone (ADR-008).

## 3. Contact protection (QR06)

**Method.** An automated test reads six replies a buyer can get before acceptance (making an offer, search, search by distance, listing detail, my offers, notifications) and looks for the farmer's phone number, exact position, surname and account ID. Other tests check that the contact endpoint refuses everyone before acceptance, allows only the two parties afterwards, and records each view.

**Result.** All pass. See `api/test/offers.test.mjs`.

## Limits of these results

- **Not a real network.** Phone and server were on one laptop. Mobile network delay comes on top of the search times.
- **Not the production database.** We used PostgreSQL + PostGIS running inside Node (PGlite), which handles one query at a time. Repeat the search test on the chosen host before relying on it.
- **Invented data.** Real listings will cluster around some crops and regions.
- **Sync losses are simulated**, on create requests only. A test on a phone in an area with poor signal is still needed.
- **Replies are not compressed yet.** The design promises gzip (QR03). The largest search reply is 9.5 KB and would be 1.4 KB with gzip.

## Run them again

    cd api
    npm run measure:search

For sync, start an empty API in one terminal (PowerShell), then run the test in another:

    cd api
    $env:PGLITE_DIR='memory'; $env:PORT='3100'; npm start

    cd mobile
    $env:MEASURE_API='http://127.0.0.1:3100'; flutter test test/measure_sync_test.dart

For contact protection: `cd api`, then `npm test`.

Raw results: `search_before_index.json`, `search.json`, `offline_sync.json`. With `DATABASE_URL` set, `measure:search` uses that database instead. It adds 50,000 listings, so point it at an empty one.
