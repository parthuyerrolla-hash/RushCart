# RushCart
[Live guest demo](https://rushcart-store.linencucumber17.chatgpt.site/) · [Video](https://software-fieldwork.linencucumber17.chatgpt.site/RushCart/demo.mp4) · [Portfolio](https://software-fieldwork.linencucumber17.chatgpt.site/)

[Read the one-page security review](docs/RushCart-Security-Review.pdf)

## Problem

When many customers try to buy the last item at once, stock can go negative. RushCart holds inventory for a limited time and deduplicates checkout requests.

## Try it

Watch the available stock, your active holds and your own paid orders. In the hosted store the countdown shows the time until the next hourly sale. The database enforces expiration even when a client clock lags. The three catalog illustrations are inline SVGs.

The public storefront uses a JavaScript Worker and a shared D1 SQL database. It accepts simulated orders only. Open a private window alongside a normal window, reserve an item in one, then check the other. Both see the reduced stock. Only the first session sees its reservation.

```mermaid
flowchart LR
 Browser -->|HTTPS, session cookie| Worker
 Worker -->|Atomic conditional insert| D1
 D1 -->|Shared inventory, session orders| Worker
```

The Worker uses hourly inventory windows. A reservation consumes stock until expiry, checkout or the next hour. Paid units remain unavailable for the rest of the hour. One session can claim one unit per product. The per-network limit for each product is one fifth of initial supply rounded up per ten minutes, within the current hourly sale. If the provider supplies no client address, the quota is shared. These limits deter casual hoarding, but are not verified buyer identities. The app retains recent orders for up to 24 hours in the UI and prunes old records on subsequent reservations.

The public deployment bundles the storefront from `public/` with `hosted/worker.mjs`. Run `node hosted/build.mjs index.js` to build the module. Bind a D1 database as DB and migrate using `hosted/schema.sql`. Run `node --test hosted/test.mjs` with Node 24 for SQLite-backed HTTP handler checks. The live service was also checked with two isolated sessions, a reservation and a simulated checkout.

The FastAPI version below includes operator features. These actions are disabled on the public storefront.

Set RUSHCART_ADMIN_TOKEN to a private random value before local startup for admin actions. Launch a sale and reserve a product. Confirm checkout or wait 90 seconds for stock to return. Check My orders, then open Administration to add a product or run an isolated benchmark.

## Why these limits?

The demo gives a single network roughly a fifth of an item’s supply in a ten-minute window. That means five of 25 headphones, three of 12 watches and two of eight cameras. This illustrative policy leaves most inventory available to other networks during a burst. It does not guarantee fairness. A sixth student on campus Wi-Fi may have to wait for a headphone reservation, even if that student has never visited before. The same student can still reserve a watch. Separate accounts with verified purchase limits and an observable queue would be better for a real sale. Choose the window and fraction using measured legitimate rejection rates and abuse patterns.

## Who gets the last item?

In the hosted version, availability and quota conditions belong to the same SQL insert. When one camera remains, the database serializes the writes. The first qualifying insert claims it. The next sees zero availability and inserts nothing. A unique key makes a retry safe. Payment changes the existing hold to paid, so it consumes no second unit. In the local FastAPI version, a transaction decrements stock only when stock is positive, then inserts the hold before committing. The hosted handler test uses SQLite as a stand-in for D1, not a production concurrency benchmark.

## Run locally

Extract the archive and open a terminal inside RushCart. With Docker Compose, run `docker compose up --build`. Open [localhost:4102](http://localhost:4102) after startup. Stop with `docker compose down`. The named volume retains the database.

For a native installation, use Python 3.12 in a fresh virtual environment and run

```sh
python -m pip install -r requirements.txt
python -m uvicorn app:app --port 4102
```

The first installation requires internet access. The default native database is demo.db in this directory. Set DB_PATH in the shell to change it. Use only sample data on a trusted local machine.

## Demo

Two independent sessions reserve items against the same inventory. The recording runs the Worker locally with a SQLite adapter. The public store uses D1.

[Captioned walkthrough](docs/walkthrough.mp4) · [Test output](docs/test-results.txt)

![Demo screen](docs/1.png)

## Architecture

```mermaid
flowchart LR
    Browser <-->|HTTP JSON| Server["FastAPI"]
    Server <--> SQLite
```

A SQLite immediate transaction serializes writers. The conditional stock decrement and hold insertion commit together. Checkout changes the same hold to paid. A one-second worker and incoming requests release overdue holds once. The browser polls the store every 1.5 seconds. The administrative page refreshes when reopened.

### Data model

products stores name, image, price, start and nonnegative stock. holds uses the reservation key as its primary key and tracks product, browser user, expiry and status. Paid holds serve as orders.

### API

POST JSON to /api/{action}. Use state to read the current data. Shared resets are disabled. To run a fresh demo locally, stop the server and start it with DB_PATH pointing to a new file. Responses contain a dashboard snapshot unless specified. Open /docs for the route schema. POST {} to state first and keep its HTTP-only session cookie. The server ignores supplied user names. Set RUSHCART_ADMIN_TOKEN before startup to enable operator actions with the X-Admin-Token header. launch opens pending sales and adds 100 units. reserve accepts product (integer) and key (unique string). checkout accepts key. add takes name, price, stock, delay in minutes and image as an empty string or JPEG/PNG data URL. benchmark returns ms, orders and stock.

## Results

In a 20-thread SQLite test, 10,000 attempts produced 100 reservations for 100 units. Repeated checkout on half of those holds produced 50 orders. All 50 expired units returned to stock exactly once.

## Verification

Run `node --test hosted/test.mjs` with Node 24. The suite uses an in-memory SQLite adapter and a controlled clock. It verifies session privacy before and after checkout, expiry at 90 seconds and at the hourly boundary, retry behavior, quota enforcement and competition for the last unit. Each test starts with a new database. The original reports of name-based hoarding and public resets came from an external review. Codex wrote and ran the additional privacy and deadline tests and drafted the security review.

Run `python -m pip install -r requirements.txt && python test_app.py`. The test uses an isolated database. Measurements are local observations and depend on hardware.

## Limitations and next steps

Local simulated purchases only. The API allows one active or purchased unit per product per session, and a separate ten-minute quota per product and peer address, computed from initial stock. SQLite serializes quota checks with inventory updates. Shared networks may hit limits together, and distributed clients can evade this control. Only trust forwarded addresses from a configured reverse proxy. Add authenticated roles, a waiting room, distributed rate limits and database concurrency tests before scaling. The included benchmark measures local database operations without HTTP.

## Authorship

OpenAI Codex assisted with implementation, testing, documentation and deployment. Commit dates are unchanged.
