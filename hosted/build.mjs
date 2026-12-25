import fs from "node:fs";
const read = (f) =>
  fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const html = read("public/index.html")
  .replace(
    /<button id="action"[\s\S]+?<\/button>/,
    '<a href="https://software-fieldwork.linencucumber17.chatgpt.site/#projects">Portfolio</a>',
  )
  .replace(
    "Launch a sale, reserve an item and check out before the timer expires.",
    "Live shared inventory · Simulated checkout. Stock refreshes on the hour. Holds expire after 90 seconds or at the next refresh, whichever comes first. One per product per session. Shared Wi-Fi limits apply separately to each item.",
  );
const assets = {
  "/": ["text/html", html],
  "/style.css": ["text/css", read("public/style.css")],
  "/app.js": [
    "text/javascript",
    read("public/app.js")
      .replace(', "Administration"', "")
      .replace("1500", "4000"),
  ],
  "/common.js": [
    "text/javascript",
    read("public/common.js").replace("● Connected", "● Live stock"),
  ],
};
fs.writeFileSync(
  process.argv[2] || "index.js",
  "const ASSETS=" + JSON.stringify(assets) + ";\n" + read("hosted/worker.mjs"),
);
