const pages = ["Storefront", "My orders", "Administration"],
  interval = 1500;
let query = "",
  sold = new Set(),
  bench = "";
async function loadTest() {
  let r = await fetch("/api/benchmark", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...adminHeaders() },
      body: "{}",
    }),
    b = await r.json();
  if (!r.ok) {
    adminToken = "";
    return toast(b.detail);
  }
  bench = `10,000 sequential attempts · ${b.orders} orders · ${b.stock} left · ${b.ms} ms (in memory)`;
  $("#result").textContent = bench;
}
async function add(e) {
  e.preventDefault();
  let d = Object.fromEntries(new FormData(e.target)),
    file = d.image;
  if (file.size > 290000) return toast("Choose an image under 290 KB");
  d.image = file.size
    ? await new Promise((resolve) => {
        let reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      })
    : "";
  if (await api("add", d)) go("Storefront");
}
function render() {
  let { products: p, holds: h, counts: c, active, now } = data;
  for (let t of p)
    if (!t.stock && !sold.has(t.id)) {
      toast(t.name + " sold out");
      sold.add(t.id);
    }
  let seconds = (t) => Math.max(0, Math.ceil(t - now));
  let orders = (items) =>
    table(
      "Product|Reference|Total|Status|Checkout",
      items.map((t) => {
        let item = p.find((x) => x.id === t.product);
        return [
          esc(item.name),
          esc(t.id.slice(0, 8)),
          money(item.price),
          t.status === "held"
            ? seconds(t.expires) + "s left"
            : t.status === "paid"
              ? "Confirmed"
              : "Expired",
          t.status === "held"
            ? `<button class="primary" data-key="${esc(t.id)}" onclick="if(confirm('Confirm simulated purchase?'))api('checkout',{key:this.dataset.key})">Check out</button>`
            : "—",
        ];
      }),
    );
  let held = h.filter((t) => t.status === "held");
  let cards = () =>
    p
      .filter((t) => t.name.toLowerCase().includes(query.toLowerCase()))
      .map(
        (t) =>
          `<section>${t.image.startsWith("data:") ? `<img src="${esc(t.image)}" alt="">` : `<div class="product">${t.image}</div>`}<h2>${esc(t.name)}</h2><p>${money(t.price)} · ${t.stock <= 12 ? `<span class="warn">${t.stock ? t.stock + " left" : "Sold out"}</span>` : t.stock + " available"}</p><button class="primary" ${!t.stock || t.starts > now ? "disabled" : ""} onclick="this.disabled=true;api('reserve',{product:${t.id},key:crypto.randomUUID()})">${!t.stock ? "Sold out" : t.starts > now ? "Starts in " + seconds(t.starts) + "s" : "Reserve for 90s"}</button></section>`,
      )
      .join("") || "No matching products.";
  $("#content").innerHTML =
    page === "Storefront"
      ? (held.length
          ? `<section><h2>Your reservations</h2>${orders(held)}</section>`
          : "") +
        `<input aria-label="Search store" placeholder="Search products" value="${esc(query)}"><div id="cards" class="grid">${cards()}</div>`
      : page === "My orders"
        ? `<section>${orders(h)}</section>`
        : stats({
            "Active visitors": active,
            Reserved: c.held || 0,
            Expired: c.expired || 0,
            Orders: c.paid || 0,
          }) +
          `<section><h2>Schedule a product</h2><form onsubmit="add(event)"><div class="grid"><label>Name<input required name="name"></label><label>Price ($)<input name="price" required type="number" min=".01" step=".01"></label><label>Units<input required name="stock" type="number" min="1" value="100"></label><label>Start in minutes<input required name="delay" type="number" min="0" value="0"></label></div><input aria-label="Product photo" type="file" name="image" accept="image/jpeg,image/png"> <button>Add product</button></form></section><section><h2>Isolated inventory test</h2><p id="result">${bench || "Try 10,000 attempts against 100 units without affecting this store."}</p><button onclick="loadTest()">Run test</button></section>`;
  if ($("#cards"))
    $("main input").oninput = (e) => {
      query = e.target.value;
      $("#cards").innerHTML = cards();
    };
}
