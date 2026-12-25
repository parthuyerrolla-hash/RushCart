const $ = (s) => document.querySelector(s),
  esc = (x) =>
    String(x)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;"),
  money = (x) =>
    Number(x).toLocaleString("en-US", { style: "currency", currency: "USD" });
let data,
  page = pages[0],
  timer,
  busy = false;
let adminToken = "";
function adminHeaders() {
  if (!adminToken) adminToken = prompt("Local operator token") || "";
  return { "X-Admin-Token": adminToken };
}
function theme() {
  document.body.classList.toggle("dark");
  localStorage.RushCartDark = document.body.classList.contains("dark");
}
if (localStorage.RushCartDark === "true") document.body.classList.add("dark");
function toast(msg) {
  $("#toast").textContent = msg;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").textContent = ""), 4000);
}
function modal(html) {
  $("#detail").innerHTML = html;
  $("#panel").showModal();
}
function stats(items) {
  return (
    '<div class="grid">' +
    Object.entries(items)
      .map(
        ([k, v]) =>
          `<section><small>${k}</small><div class="metric">${v}</div></section>`,
      )
      .join("") +
    "</div>"
  );
}
function table(head, items) {
  return items.length
    ? `<table><thead><tr>${head
        .split("|")
        .map((h) => "<th>" + h + "</th>")
        .join(
          "",
        )}</tr></thead><tbody>${items.map((r) => "<tr>" + r.map((x, i) => '<td data-label="' + head.split("|")[i] + '">' + x + "</td>").join("") + "</tr>").join("")}</tbody></table>`
    : "<p>No matching records yet.</p>";
}
function chart(values, labels) {
  let max = Math.max(1, ...values),
    w = 900 / values.length;
  return `<svg viewBox="0 0 900 160" preserveAspectRatio="none" role="img" aria-label="Trend from oldest to newest">${values.map((v, i) => `<rect x="${i * w}" y="${160 - (v / max) * 155}" width="${w * 0.84}" height="${(v / max) * 155}" rx="3" fill="var(--a)" opacity="${0.5 + (0.5 * v) / max}"><title>${labels[i]} · ${v.toFixed(2)}</title></rect>`).join("")}</svg><div class="row"><small class="push">${labels[0]}</small><small>${labels.at(-1)}</small></div>`;
}
function go(p) {
  page = p;
  $("nav").innerHTML = pages
    .map(
      (x) =>
        `<button aria-current="${x === page ? "page" : "false"}" class="${x === page ? "active" : ""}" onclick="go('${x}')">${x}</button>`,
    )
    .join("");
  $("#title").textContent = p === pages[0] ? "Flash sale" : p;
  render();
}
async function api(action = "state", args = {}, silent = false) {
  if (busy && silent) return;
  busy = true;
  try {
    let r = await fetch("/api/" + action, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(["add", "launch"].includes(action) ? adminHeaders() : {}),
        },
        body: JSON.stringify(args),
      }),
      result = await r.json();
    if (r.status === 403) adminToken = "";
    if (!r.ok) throw Error(result.detail || "Request failed");
    $("#status").textContent = "● Connected";
    if (result.message) toast(result.message);
    data = result;
    receivedAt = Date.now();
    const focus = document.activeElement;
    if (silent && focus.matches('[aria-label="Search store"]')) {
      const range = [focus.selectionStart, focus.selectionEnd];
      render();
      const search = document.querySelector('[aria-label="Search store"]');
      search.focus({ preventScroll: true });
      search.setSelectionRange(...range);
    } else if (
      !silent ||
      !document.querySelector("input:focus, select:focus,button:active")
    )
      go(page);
    return true;
  } catch (e) {
    toast(e.message);
    if (e instanceof TypeError) $("#status").textContent = "Offline";
  } finally {
    busy = false;
  }
}
window.addEventListener("load", () => {
  api();
  if (interval)
    setInterval(
      () =>
        page === "Administration" ||
        page === "Simulator" ||
        document.querySelector("dialog[open]")
          ? null
          : api("state", {}, true),
      interval,
    );
});
