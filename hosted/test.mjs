import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./worker.mjs";
test("shared reservations, checkout, expiry and address quota", async () => {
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
  db.exec("UPDATE sales SET created=created-100 WHERE paid=0");
  assert.equal((await (await send("state", b)).json()).products[0].stock, 24);
  assert.equal((await send("reset", a)).status, 404);
  db.close();
});
