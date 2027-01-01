// Pages are network-first with a saved fallback; hashed app code is saved on first use.
const PAGES = "mm-shell-v2";
const CODE = "mm-code-v1";
const SHELL = ["/login", "/manifest.webmanifest", "/icon.svg"];
// Pages that work offline, in the order an offline launch prefers them.
const OFFLINE_PAGES = ["/attendance", "/gradebook"];
const SLOW_NETWORK_MS = 6000;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(PAGES).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== PAGES && k !== CODE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Browsers reject a stored redirect as a page, so only plain successful responses are kept.
const canSave = (res) => res.ok && !res.redirected && res.type === "basic";

async function savePage(request, res) {
  if (canSave(res)) await (await caches.open(PAGES)).put(request, res);
}

async function savedPage(request) {
  const pages = await caches.open(PAGES);
  const exact = await pages.match(request, { ignoreSearch: true });
  if (exact) return exact;
  // Launching from the home-screen icon lands here: send the teacher to a page that works offline.
  const asked = new URL(request.url).pathname;
  for (const page of OFFLINE_PAGES) {
    if (page !== asked && (await pages.match(page))) return Response.redirect(page);
  }
  return pages.match("/login");
}

async function openPage(event) {
  const { request } = event;
  const network = fetch(request);
  event.waitUntil(network.then((res) => savePage(request, res.clone())).catch(() => {}));
  const timeout = new Promise((resolve) => setTimeout(resolve, SLOW_NETWORK_MS));
  try {
    const res = await Promise.race([network, timeout]);
    if (res) return res;
  } catch {
    return (await savedPage(request)) ?? Response.error();
  }
  const exact = await (await caches.open(PAGES)).match(request, { ignoreSearch: true });
  return exact ?? network.catch(async () => (await savedPage(request)) ?? Response.error());
}

async function openCode(request) {
  const code = await caches.open(CODE);
  const saved = await code.match(request);
  if (saved) return saved;
  const res = await fetch(request);
  if (res.ok) await code.put(request, res.clone());
  return res;
}

// Code files appear in the HTML both as /_next/static/… tags and as static/… entries in page data.
function codeUrls(html) {
  const paths = html.match(/static\/(?:chunks|css|media)\/[^"'\\\s?]+\.(?:js|css|woff2?)/g) ?? [];
  return [...new Set(paths)].map((p) => new URL(`/_next/${p}`, self.location.origin).href);
}

async function savePageWithCode(url) {
  const res = await fetch(url);
  if (!canSave(res)) return;
  const pages = await caches.open(PAGES);
  const code = await caches.open(CODE);
  const needed = codeUrls(await res.clone().text());
  const missing = [];
  for (const u of needed) if (!(await code.match(u))) missing.push(u);
  // Code first: a saved page without its code would open blank.
  await code.addAll(missing);
  await pages.put(url, res);

  // Drop code from old releases that no saved page uses.
  const inUse = new Set();
  for (const r of await pages.matchAll()) {
    if (r.headers.get("content-type")?.includes("html")) codeUrls(await r.text()).forEach((u) => inUse.add(u));
  }
  for (const r of await code.keys()) if (!inUse.has(r.url)) await code.delete(r);
}

// One at a time: saving a page drops code no saved page uses, which could be code for the next one.
let saving = Promise.resolve();
self.addEventListener("message", (event) => {
  const { type, url } = event.data ?? {};
  if (type !== "SAVE_PAGE" || !OFFLINE_PAGES.includes(url)) return;
  saving = saving.then(() => savePageWithCode(url)).catch(() => {});
  event.waitUntil(saving);
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (request.mode === "navigate") event.respondWith(openPage(event));
  else if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(openCode(request));
  }
});
