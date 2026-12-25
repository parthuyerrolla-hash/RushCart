import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./worker.mjs";
test("shared reservations, checkout, expiry and address quota", async (t) => {
  t.mock.method(Date, "now", () => Date.UTC(2026, 0, 1, 12, 15));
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
  db.close();
});
