from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from contextlib import contextmanager
import sqlite3, random, time, os, json, statistics, uuid, math

app = FastAPI()
DB = os.getenv("DB_PATH", "demo.db")


@contextmanager
def transaction():
    con = sqlite3.connect(DB, timeout=30)
    con.row_factory = sqlite3.Row
    try:
        with con:
            con.execute("BEGIN IMMEDIATE")
            yield con
    finally:
        con.close()


def rows(c, sql, *args):
    return list(map(dict, c.execute(sql, args)))


def check(ok, message):
    if not ok:
        raise HTTPException(400, message)


from fastapi import Request, Response
import secrets, hashlib, hmac
from threading import Thread
from contextlib import asynccontextmanager
from threading import Event


def seed(c):
    c.execute(
        "CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT,price REAL,stock INTEGER CHECK(stock>=0),starts REAL,image TEXT)"
    )
    c.execute(
        "CREATE TABLE IF NOT EXISTS holds(id TEXT PRIMARY KEY,user TEXT,product INTEGER REFERENCES products(id),expires REAL,status TEXT)"
    )
    c.execute("DELETE FROM holds")
    c.execute("DELETE FROM products")
    c.executemany(
        "INSERT INTO products VALUES(NULL,?,?,?,?,?)",
        [
            ("Studio headphones", 89, 25, 0, "🎧"),
            ("Trail watch", 59, 12, 0, "⌚"),
            ("Instant camera", 99, 8, time.time() + 180, "📷"),
        ],
    )


def expire(c, now):
    for h in rows(c, "SELECT * FROM holds WHERE status='held' AND expires<=?", now):
        c.execute("UPDATE products SET stock=stock+1 WHERE id=?", (h["product"],))
        c.execute("UPDATE holds SET status='expired' WHERE id=?", (h["id"],))


def reserve(c, user, p, key, now):
    old = rows(c, "SELECT * FROM holds WHERE id=?", key)
    if old:
        check(
            old[0]["user"] == user and old[0]["product"] == p,
            "Reservation key conflict",
        )
        return old[0]["status"]
    if not c.execute(
        "UPDATE products SET stock=stock-1 WHERE id=? AND stock>0 AND starts<=?",
        (p, now),
    ).rowcount:
        return "unavailable"
    c.execute("INSERT INTO holds VALUES(?,?,?,?,'held')", (key, user, p, now + 90))
    return "held"


def checkout(c, user, key):
    c.execute(
        "UPDATE holds SET status='paid' WHERE id=? AND user=? AND status='held'",
        (key, user),
    )
    check(
        rows(
            c, "SELECT id FROM holds WHERE id=? AND user=? AND status='paid'", key, user
        ),
        "Reservation expired or unavailable",
    )


def worker(stop):
    while not stop.wait(1):
        with transaction() as c:
            expire(c, time.time())


@asynccontextmanager
async def lifespan(app):
    stop = Event()
    thread = Thread(target=worker, args=(stop,), daemon=True)
    thread.start()
    yield
    stop.set()
    thread.join()


app = FastAPI(lifespan=lifespan)
with transaction() as c:
    if not rows(c, "SELECT name FROM sqlite_master WHERE name='products'"):
        seed(c)
    c.execute("CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,seen REAL)")
    c.execute(
        "CREATE TABLE IF NOT EXISTS quota(id TEXT PRIMARY KEY,network TEXT,created REAL)"
    )
    c.execute("CREATE INDEX IF NOT EXISTS quota_network ON quota(network,created)")
    c.execute(
        "CREATE TABLE IF NOT EXISTS server_key(id INTEGER PRIMARY KEY,secret BLOB)"
    )
    c.execute(
        "INSERT OR IGNORE INTO server_key VALUES(1,?)", (secrets.token_bytes(32),)
    )
    secret = c.execute("SELECT secret FROM server_key WHERE id=1").fetchone()[0]


def network_id(request):
    peer = request.client.host if request.client else "unknown"
    return hmac.new(secret, peer.encode(), hashlib.sha256).hexdigest()


def session(request, response, c, now):
    cookie = request.cookies.get("rush_session", "")
    user = hashlib.sha256(cookie.encode()).hexdigest()
    c.execute("DELETE FROM sessions WHERE seen < ?", (now - 86400,))
    c.execute("DELETE FROM quota WHERE created < ?", (now - 600,))
    if not c.execute("UPDATE sessions SET seen=? WHERE id=?", (now, user)).rowcount:
        if request.url.path != "/api/state":
            raise HTTPException(401, "Open the storefront to start a session.")
        cookie = secrets.token_urlsafe(32)
        user = hashlib.sha256(cookie.encode()).hexdigest()
        c.execute("INSERT INTO sessions VALUES(?,?)", (user, now))
        response.set_cookie(
            "rush_session",
            cookie,
            httponly=True,
            samesite="strict",
            secure=request.url.scheme == "https",
        )
    return user


def benchmark():
    c = sqlite3.connect(":memory:")
    c.row_factory = sqlite3.Row
    seed(c)
    c.execute("UPDATE products SET stock=100 WHERE id=1")
    start = time.perf_counter()
    for i in range(10000):
        key = str(i)
        if reserve(c, "load", 1, key, 1) == "held":
            checkout(c, "load", key)
            checkout(c, "load", key)
    return dict(
        ms=round(1000 * (time.perf_counter() - start)),
        orders=c.execute("SELECT count(*) FROM holds WHERE status='paid'").fetchone()[
            0
        ],
        stock=c.execute("SELECT stock FROM products WHERE id=1").fetchone()[0],
    )


@app.post("/api/{action}")
def request(action: str, d: dict, request: Request, response: Response):
    if action == "reset":
        raise HTTPException(403, "Shared data cannot be reset through HTTP")
    if action in {"add", "launch", "benchmark"}:
        expected = os.getenv("RUSHCART_ADMIN_TOKEN", "")
        if not expected or not secrets.compare_digest(
            expected.encode(), request.headers.get("X-Admin-Token", "").encode()
        ):
            raise HTTPException(403, "Admin access required")
    response.headers["Cache-Control"] = "no-store"
    if action == "benchmark":
        return benchmark()
    with transaction() as c:
        now = time.time()
        user = session(request, response, c, now)
        expire(c, now)
        msg = ""
        if action == "launch":
            c.execute("UPDATE products SET starts=? WHERE starts>?", (now, now))
            c.execute(
                "INSERT INTO products VALUES(NULL,'Flash edition',45,100,?,'🎒')",
                (now,),
            )
            msg = "Sale live · 100 new units"
        if action == "add":
            stock, price, delay = int(d["stock"]), float(d["price"]), int(d["delay"])
            check(
                0 < stock <= 100000
                and 0 < price < 1e7
                and 0 <= delay <= 525600
                and 0 < len(d["name"].strip()) <= 70,
                "Check product values",
            )
            img = d["image"]
            check(
                not img
                or (
                    img.startswith(
                        ("data:image/png;base64,", "data:image/jpeg;base64,")
                    )
                    and len(img) < 400000
                ),
                "Use a smaller PNG or JPEG",
            )
            c.execute(
                "INSERT INTO products VALUES(NULL,?,?,?,?,?)",
                (d["name"], price, stock, now + 60 * delay, img or "📦"),
            )
            msg = "Product added"
        if action == "reserve":
            key = d.get("key")
            check(
                isinstance(key, str)
                and 1 <= len(key) <= 80
                and type(d.get("product")) is int,
                "Invalid reservation",
            )
            if not rows(c, "SELECT 1 FROM holds WHERE id=?", key):
                network = network_id(request)
                recent = c.execute(
                    "SELECT count(*) FROM quota q JOIN holds h ON h.id=q.id WHERE q.network=? AND h.product=?",
                    (network, d["product"]),
                ).fetchone()[0]
                owned = c.execute(
                    "SELECT count(*) FROM holds WHERE user=? AND product=? AND status IN ('held','paid')",
                    (user, d["product"]),
                ).fetchone()[0]
                # Reconstruct total supply from free, held and sold units.
                supply = c.execute(
                    "SELECT stock+(SELECT count(*) FROM holds WHERE product=products.id AND status IN ('held','paid')) FROM products WHERE id=?",
                    (d["product"],),
                ).fetchone()
                check(supply is not None, "Unknown product")
                limit = math.ceil(supply[0] / 5)
                if recent >= limit or owned >= 1:
                    raise HTTPException(
                        429,
                        f"One per item per session. This network can reserve {limit} of this product in ten minutes.",
                    )
                c.execute("INSERT INTO quota VALUES(?,?,?)", (key, network, now))
            check(
                reserve(c, user, d["product"], d["key"], now) != "unavailable",
                "Product unavailable",
            )
            msg = "Reserved for 90 seconds"
        if action == "checkout":
            checkout(c, user, d["key"])
            msg = "Demo order confirmed"
        return dict(
            products=rows(c, "SELECT * FROM products ORDER BY id DESC"),
            holds=rows(c, "SELECT * FROM holds WHERE user=? ORDER BY rowid DESC", user),
            counts={
                r["status"]: r["n"]
                for r in rows(c, "SELECT status,count(*) n FROM holds GROUP BY status")
            },
            active=c.execute(
                "SELECT count(*) FROM sessions WHERE seen>?", (now - 10,)
            ).fetchone()[0],
            now=now,
            message=msg,
        )


app.mount("/", StaticFiles(directory="public", html=True))
