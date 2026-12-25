// The deployment build embeds the public client as ASSETS. All order state lives in D1.
const products = [
  {
    id: 1,
    name: "Studio headphones",
    price: 89,
    stock: 25,
    starts: 0,
    image: "🎧",
  },
  { id: 2, name: "Trail watch", price: 59, stock: 12, starts: 0, image: "⌚" },
  {
    id: 3,
    name: "Instant camera",
    price: 99,
    stock: 8,
    starts: 0,
    image: "📷",
  },
];
// Limit each network to roughly one fifth of each drop in ten minutes.
// Do not let a popular item block other products on shared Wi-Fi.
const networkLimit = (stock) => Math.ceil(stock / 5);
const digest = async (str) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str)),
    ),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
export default {
  async fetch(req, env) {
    const url = new URL(req.url),
      path = url.pathname;
    if (req.method === "GET" && Object.hasOwn(ASSETS, path)) {
      const [type, data] = ASSETS[path];
      return new Response(data, {
        headers: {
          "Content-Type": type + "; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const headers = { "Cache-Control": "private, no-store" };
    const reply = (value, status = 200) =>
      Response.json(value, { status, headers });
    const reject = (detail, status = 400) => reply({ detail }, status);
    if (
      req.method !== "POST" ||
      !["/api/state", "/api/reserve", "/api/checkout"].includes(path)
    )
      return reject("Unsupported action", 404);
    if (req.headers.get("origin") && req.headers.get("origin") !== url.origin)
      return reject("Same-origin requests only", 403);
    if (
      !req.headers.get("content-type")?.startsWith("application/json") ||
      Number(req.headers.get("content-length")) > 2048
    )
      return reject("Expected a small JSON request");
    const d = await req.json().catch(() => null);
    if (!d || typeof d !== "object") return reject("Invalid input");
    let cookie = req.headers
      .get("cookie")
      ?.match(/(?:^|;\s*)__Host-rush=([a-f0-9-]{36})(?:;|$)/)?.[1];
    if (!cookie) {
      if (path !== "/api/state")
        return reject("Open the store to start a session.", 401);
      cookie = crypto.randomUUID();
      headers["Set-Cookie"] =
        "__Host-rush=" +
        cookie +
        "; HttpOnly; Secure; Path=/; SameSite=Strict; Max-Age=86400";
    }
    const now = Math.floor(Date.now() / 1000),
      owner = await digest(cookie);
    const sql = (q, ...args) => env.DB.prepare(q).bind(...args);
    const first = now - (now % 3600);
    const active = "created >= ? AND (paid=1 OR created>?)";
    let message = "";
    if (path !== "/api/state") {
      if (typeof d.key !== "string" || !/^[0-9a-f-]{36}$/.test(d.key))
        return reject("Invalid reservation reference");
      if (path === "/api/reserve") {
        let p = products.find((p) => p.id === d.product);
        if (!p) return reject("Unknown product");
        const network = await digest(
          first + "|" + (req.headers.get("cf-connecting-ip") || "shared"),
        );
        // SQLite serializes the quota and capacity checks with the insert.
        await env.DB.batch([
          sql("DELETE FROM sales WHERE created<?", first - 86400),
          sql(
            `INSERT OR IGNORE INTO sales(id,owner,network,product,created)
       SELECT ?,?,?,?,?
       WHERE (SELECT count(*) FROM sales WHERE product=? AND ${active}) < ?
       AND NOT EXISTS(SELECT 1 FROM sales WHERE owner=? AND product=? AND ${active})
       AND (SELECT count(*) FROM sales WHERE network=? AND product=? AND created>?)<?`,
            d.key,
            owner,
            network,
            p.id,
            now,
            p.id,
            first,
            now - 90,
            p.stock,
            owner,
            p.id,
            first,
            now - 90,
            network,
            p.id,
            now - 600,
            networkLimit(p.stock),
          ),
        ]);
        let row = await sql(
          "SELECT product FROM sales WHERE id=? AND owner=?",
          d.key,
          owner,
        ).first();
        if (!row || row.product !== p.id)
          return reject(
            `Unavailable. One per session. This network can reserve ${networkLimit(p.stock)} of this item in ten minutes. Other items have separate limits.`,
            429,
          );
        message = "Reserved for up to 90 seconds";
      } else {
        const paid = await sql(
          "UPDATE sales SET paid=1 WHERE id=? AND owner=? AND created>=? AND (paid=1 OR created>?) RETURNING id",
          d.key,
          owner,
          first,
          now - 90,
        ).first();
        if (!paid) return reject("Reservation unavailable or expired", 409);
        message = "Simulated order confirmed";
      }
    }
    const [counts, mine] = await env.DB.batch([
      sql(
        `SELECT product,count(*) AS units FROM sales WHERE ${active} GROUP BY product`,
        first,
        now - 90,
      ),
      sql(
        "SELECT id,product,created,paid FROM sales WHERE owner=? AND created>=? ORDER BY created DESC LIMIT 50",
        owner,
        first - 86400,
      ),
    ]);
    return reply({
      now,
      message,
      counts: {},
      active: 1,
      products: products.map((p) => ({
        ...p,
        stock:
          p.stock -
          (counts.results.find((r) => r.product === p.id)?.units || 0),
      })),
      holds: mine.results.map((h) => ({
        ...h,
        expires: Math.min(h.created + 90, first + 3600),
        status: h.paid
          ? "paid"
          : h.created >= first && h.created > now - 90
            ? "held"
            : "expired",
      })),
    });
  },
};
