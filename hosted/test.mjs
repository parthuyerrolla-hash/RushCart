import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./worker.mjs";
function fixture(t) {
  let now = Date.UTC(2026, 0, 1, 12, 15);
  t.mock.method(Date, "now", () => now);
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  const DB = {
    prepare: (q) => ({
      bind: (...args) => ({
        first: () => db.prepare(q).get(...args),
        all: () => ({ results: db.prepare(q).all(...args) }),
      }),
    }),
    batch: (queries) => queries.map((q) => q.all()),
  };
  const send = (action, cookie = "", body = {}) =>
    worker.fetch(
      new Request("https://shop.test/api/" + action, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(body),
      }),
      { DB },
    );
  const start = async () =>
    (await send("state")).headers.get("Set-Cookie").split(";")[0];
  t.after(() => db.close());
  return { db, start, send, advance: seconds => { now += seconds * 1000; } };
}

test("shared reservations, checkout, expiry and address quota", async (t) => {
  const { db, start, send } = fixture(t);
  const a = await start(),
    b = await start(),
    key = crypto.randomUUID();
  const order = { key, product: 1 };
  assert.equal((await send("reserve", a, order)).status, 200);
  assert.equal((await send("reserve", a, order)).status, 200);
  assert.equal((await (await send("state", b)).json()).products[0].stock, 24);
  assert.equal((await send("checkout", b, { key })).status, 409);
  assert.equal((await send("checkout", a, { key })).status, 200);
  assert.equal((await send("checkout", a, { key })).status, 200);
  for (let i = 0; i < 5; i++) {
    const result = await send("reserve", await start(), {
      product: 1,
      key: crypto.randomUUID(),
    });
    assert.equal(result.status, i < 4 ? 200 : 429);
  }
  // A different product still has its own allowance on the same Wi-Fi.
  for (let i = 0; i < 4; i++) {
    const response = await send("reserve", await start(), {
      product: 2,
      key: crypto.randomUUID(),
    });
    assert.equal(response.status, i < 3 ? 200 : 429);
  }
  db.exec("UPDATE sales SET created=created-100 WHERE paid=0");
  assert.equal((await (await send("state", b)).json()).products[0].stock, 24);
  assert.equal((await send("reset", a)).status, 404);
  db.exec("DELETE FROM sales");
  // Seven occupied units leave exactly one camera for two competing buyers.
  for (let i = 0; i < 7; i++)
    db.prepare("INSERT INTO sales VALUES(?,?,?,?,?,1)").run(
      crypto.randomUUID(),
      crypto.randomUUID(),
      String(i),
      3,
      Date.now() / 1000,
    );
  const contenders = await Promise.all(
    [a, b].map((cookie) =>
      send("reserve", cookie, { product: 3, key: crypto.randomUUID() }),
    ),
  );
  assert.deepEqual(contenders.map((r) => r.status).sort(), [200, 429]);
  assert.equal((await (await send("state", b)).json()).products[2].stock, 0);
});

test("a guest sees shared availability but only their own orders", async (t) => {
  const { send, start } = fixture(t);
  const a = await start(), b = await start(), key = crypto.randomUUID();
  assert.notEqual(a, b);
  assert.equal((await send("reserve", a, { product: 1, key })).status, 200);
  for (const status of ["held", "paid"]) {
    if (status === "paid")
      assert.equal((await send("checkout", a, { key })).status, 200);
    const mine = await (await send("state", a)).json();
    assert.equal(mine.holds.length, 1);
    assert.equal(mine.holds[0].status, status);
    const response = await send("state", b);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const other = await response.json();
    assert.equal(other.products[0].stock, 24);
    assert.deepEqual(other.holds, []);
  }
});

for (const [label, startOffset, lifetime] of [
  ["90-second deadline", 0, 90],
  ["hourly sale boundary", 45 * 60 - 5, 5],
]) {
  test("unpaid holds end exactly at the " + label, async (t) => {
    const { send, start, advance } = fixture(t);
    advance(startOffset);
    const guest = await start(), key = crypto.randomUUID();
    const state = async () => (await send("state", guest)).json();
    assert.equal((await send("reserve", guest, { key, product: 1 })).status, 200);
    advance(lifetime - 1);
    const before = await state();
    assert.equal(before.holds[0].status, "held");
    assert.equal(before.products[0].stock, 24);
    advance(1);
    assert.equal((await send("checkout", guest, { key })).status, 409);
    const after = await state();
    assert.equal(after.holds[0].status, "expired");
    assert.equal(after.products[0].stock, 25);
  });
}
