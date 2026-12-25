# RushCart
[Live guest demo](https://software-fieldwork.linencucumber17.chatgpt.site/RushCart/) · [Video](https://software-fieldwork.linencucumber17.chatgpt.site/RushCart/demo.mp4) · [Portfolio](https://software-fieldwork.linencucumber17.chatgpt.site/)

## Problem

When many customers try to buy the last item at once, stock can go negative. RushCart holds inventory for a limited time and deduplicates checkout requests.

## Try it

Browser stock and timers are isolated to a page. The server version handles concurrent clients and background expiry.

Launch a sale and reserve a product. Confirm checkout or wait 90 seconds for stock to return. Check My orders, then open Administration to add a product or run an isolated benchmark.

## Run locally

Extract the archive and open a terminal inside RushCart. With Docker Compose, run `docker compose up --build`. Open [localhost:4102](http://localhost:4102) after startup. Stop with `docker compose down`. The named volume retains the database.

For a native installation, use Python 3.12 in a fresh virtual environment and run

```sh
python -m pip install -r requirements.txt
python -m uvicorn app:app --port 4102
```

The first installation requires internet access. The default native database is demo.db in this directory. Set DB_PATH in the shell to change it. Use only sample data on a trusted local machine.

## Demo

[66-second captioned walkthrough](docs/walkthrough.mp4) · [Test output](docs/test-results.txt)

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

Run `python -m pip install -r requirements.txt && python test_app.py`. The test uses an isolated database. Measurements are local observations and depend on hardware.

## Limitations and next steps

Local simulated purchases only. The API allows one active or purchased unit per product per session, and five new holds per peer address per ten minutes. SQLite serializes quota checks with inventory updates. Shared networks may hit limits together, and distributed clients can evade this control. Only trust forwarded addresses from a configured reverse proxy. Add authenticated roles, a waiting room, distributed rate limits and database concurrency tests before scaling. The included benchmark measures local database operations without HTTP.

## Authorship

OpenAI Codex assisted with implementation, testing, documentation and deployment. Commit dates are unchanged.
