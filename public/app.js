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
          `<section>${productArt(t)}<h2>${esc(t.name)}</h2><p><b>${money(t.price)}</b>${t.stock <= 12 ? `<span class="warn">${t.stock ? t.stock + " left" : "Sold out"}</span>` : t.stock + " available"}</p><button class="primary" ${!t.stock || t.starts > now ? "disabled" : ""} onclick="this.disabled=true;api('reserve',{product:${t.id},key:crypto.randomUUID()})">${!t.stock ? "Sold out" : t.starts > now ? "Starts in " + seconds(t.starts) + "s" : "Reserve for 90s"}</button></section>`,
      )
      .join("") || "No matching products.";
  $("#content").innerHTML =
    page === "Storefront"
      ? (held.length
          ? `<section><h2>Your reservations</h2>${orders(held)}</section>`
          : "") +
        `<section class="inventory"><div><small>Units available</small><strong>${p.reduce((s, item) => s + (item.starts <= now ? item.stock : 0), 0)}</strong></div><div><small>My holds</small><strong>${held.length}</strong></div><div><small>My orders</small><strong>${h.filter((o) => o.status === "paid").length}</strong></div></section><div class="sale-head"><h2>Shop the drop</h2><span class="clock"></span><input aria-label="Search store" placeholder="Search products" value="${esc(query)}"></div><div id="cards" class="grid">${cards()}</div>`
      : page === "My orders"
        ? `<section>${orders(h)}</section>`
        : stats({
            "Active visitors": active,
            Reserved: c.held || 0,
            Expired: c.expired || 0,
            Orders: c.paid || 0,
          }) +
          `<section><h2>Schedule a product</h2><form onsubmit="add(event)"><div class="grid"><label>Name<input required name="name"></label><label>Price ($)<input name="price" required type="number" min=".01" step=".01"></label><label>Units<input required name="stock" type="number" min="1" value="100"></label><label>Start in minutes<input required name="delay" type="number" min="0" value="0"></label></div><input aria-label="Product photo" type="file" name="image" accept="image/jpeg,image/png"> <button>Add product</button></form></section><section><h2>Isolated inventory test</h2><p id="result">${bench || "Try 10,000 attempts against 100 units without affecting this store."}</p><button onclick="loadTest()">Run test</button></section>`;
  refreshClock();
  if ($("#cards"))
    $("main input").oninput = (e) => {
      query = e.target.value;
      $("#cards").innerHTML = cards();
    };
}

// Inline illustrations for the three seeded products. Uploaded images stay local to the store.
function productArt(t) {
  if (t.image.startsWith("data:")) return `<img src="${esc(t.image)}" alt="">`;
  const index = ["🎧", "⌚", "📷"].indexOf(t.image);
  if (index < 0) return `<div class="product">${esc(t.image)}</div>`;
  const id = "art" + t.id;
  const gradients = [
    ["#635969", "#282332", "#130e1c", "#4a4051"],
    ["#fffdf9", "#f5ede1", "#cfbcae", "#f7eddf"],
    ["#ffe3e9", "#dc8296", "#a14a66", "#f3afbb"],
    ["#827889", "#1f182e", "#090812", "#393240"],
  ];
  const defs = gradients
    .map(
      (a, i) =>
        `<linearGradient id="${id}-${i}" x2=".9" y2=".25">${a.map((v, j) => `<stop offset="${[0, 0.42, 0.78, 1][j]}" stop-color="${v}"/>`).join("")}</linearGradient>`,
    )
    .join("");
  const paint = (i) => "url(#" + id + "-" + i + ")";
  const phones = `<g transform="rotate(-14 130 105)">
 <path d="M55 125C30 -7 226 -7 205 125" fill="none" stroke="#201923" stroke-width="17"/>
 <path d="M54 106C49 -1 211 -1 206 106" fill="none" stroke="${paint(0)}" stroke-width="20"/>
 <path d="M49 95C57 3 201 1 211 95" fill="none" stroke="#9e90a4" stroke-opacity=".55" stroke-width="2"/>
 ${[1, -1].map((side) => `<g transform="translate(130 0) scale(${side} 1) translate(-130 0) rotate(-19 66 142)"><rect x="59" y="86" width="10" height="39" rx="5" fill="${paint(2)}"/><rect x="36" y="106" width="55" height="77" rx="26" fill="${paint(0)}"/><rect x="61" y="100" width="37" height="92" rx="18" fill="${paint(3)}"/><rect x="70" y="105" width="24" height="80" rx="11" fill="#251f2e" stroke="#493e50"/><path d="M49 120Q39 138 47 163" fill="none" stroke="#c6919a" stroke-width="2"/></g>`).join("")}</g>`;
  const watch = `<g transform="rotate(19 130 105)"><rect x="101" y="4" width="58" height="202" rx="17" fill="${paint(2)}"/><rect x="110" y="6" width="40" height="192" rx="11" stroke="#fcbdc6" stroke-dasharray="2 2" fill="none"/>
 <rect x="177" y="76" width="12" height="21" rx="5" fill="${paint(0)}"/><circle cx="130" cy="105" r="56" fill="${paint(1)}" stroke="#8f7369"/><circle cx="130" cy="105" r="50" fill="#181421"/>
 <circle cx="130" cy="105" r="44" stroke="#dbcac9" stroke-width="4" stroke-dasharray="1 6" fill="none"/><circle cx="130" cy="105" r="35" stroke="#fa99b4" stroke-width="4" stroke-dasharray="161 62" fill="none"/>
 <path d="M112 93L130 105L148 79" fill="none" stroke="white" stroke-width="4" stroke-linecap="round"/><path d="M130 105L151 121" stroke="#ffc862" stroke-width="2"/><circle cx="130" cy="105" r="4" fill="#fff"/></g>`;
  const camera = `<g transform="rotate(-10 130 105)"><rect x="52" y="41" width="32" height="17" rx="6" fill="${paint(0)}"/><rect x="34" y="50" width="192" height="125" rx="26" fill="#b39c89"/><rect x="34" y="45" width="192" height="124" rx="24" fill="${paint(1)}" stroke="#d4bcac"/><path d="M36 103H224V140H36" fill="#d58183"/>
 <rect x="52" y="60" width="44" height="22" rx="6" fill="#1d1926"/><rect x="58" y="65" width="32" height="12" rx="2" fill="#fff9e9"/><rect x="183" y="58" width="28" height="22" rx="6" fill="${paint(0)}"/><circle cx="66" cy="121" r="13" fill="#faf0d8"/><circle cx="66" cy="121" r="10" fill="#ec6743"/>
 <circle cx="138" cy="111" r="51" fill="${paint(1)}" stroke="#a99a8b"/><circle cx="138" cy="111" r="43" fill="${paint(0)}"/><circle cx="138" cy="111" r="34" stroke="#a4969e" fill="${paint(3)}"/><circle cx="138" cy="111" r="23" stroke="#56415f" stroke-width="5" fill="#0f1024"/><circle cx="131" cy="103" r="9" fill="#6f819a" opacity=".68"/><circle cx="149" cy="121" r="4" fill="#b5acd0"/></g>`;
  return `<div class="product art${index}"><svg viewBox="0 0 260 218" aria-hidden="true"><defs>${defs}</defs>${[phones, watch, camera][index]}</svg></div>`;
}

function refreshClock() {
  const el = document.querySelector(".clock");
  if (
    !el ||
    !data?.now ||
    !document.querySelector("header + nav") ||
    pages.includes("Administration")
  )
    return;
  const now =
    data.now + Math.max(0, Math.floor((Date.now() - receivedAt) / 1000));
  const left = 3600 - (now % 3600);
  el.textContent =
    "Stock refresh in " +
    String(Math.floor(left / 60)).padStart(2, "0") +
    ":" +
    String(Math.floor(left % 60)).padStart(2, "0");
}
let receivedAt = Date.now();
setInterval(refreshClock, 1000);
