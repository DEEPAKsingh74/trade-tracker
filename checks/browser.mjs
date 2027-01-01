// Run against the built project with local Chrome and isolated, fictional profiles.
import { strict as assert } from "node:assert";
import { readFile, readdir } from "node:fs/promises";
import { chromium } from "playwright-core";
import { preview } from "vite";

const base = "/trade-tracker/";
const assets = await readdir("dist/assets");
const paths = new Set([base, ...assets.map((name) => base + "assets/" + name)]);
const server = await preview({
  base,
  preview: { host: "127.0.0.1", port: 0, open: false },
});
const origin = "http://127.0.0.1:" + server.httpServer.address().port;
const phrase = "fictional release check phrase";
const marker = "PRIVATE-TEST-TRADE";
const note = "<b id=note-probe>" + marker + "</b>";
const key = "trade-tracker.journal";
const failures = [];
const requests = [];
let browser;
const button = (page, name) => page.getByRole("button", { name, exact: true });
const saved = (p) => p.evaluate((k) => localStorage.getItem(k), key);
async function profile(width, timezoneId) {
  const context = await browser.newContext({
    viewport: { width, height: 820 },
    timezoneId,
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (
      url.origin !== origin ||
      !paths.has(url.pathname) ||
      url.search ||
      request.method() !== "GET" ||
      request.postData() ||
      JSON.stringify(request.headers()).includes(marker)
    ) {
      failures.push("Unexpected network request");
      return route.abort();
    }
    requests.push(url.pathname);
    return route.continue();
  });
  context.on("page", (page) => {
    page.on("pageerror", () => failures.push("Browser error"));
    page.on("websocket", () => failures.push("Unexpected WebSocket"));
    page.on("console", (msg) => {
      if ([marker, phrase].some((s) => msg.text().includes(s)))
        failures.push("Sensitive console output");
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  await page.clock.install();
  await page.goto(origin + base);
  await page.getByText("Create your journal").waitFor();
  return page;
}
async function inspect(p) {
  const state = await p.evaluate(async () => ({
    local: { ...localStorage },
    session: { ...sessionStorage },
    cookies: document.cookie,
    indexed: await indexedDB.databases(),
    cache: await caches.keys(),
    scripts: [...document.scripts].map((s) => s.src),
  }));
  assert.deepEqual(Object.keys(state.local), [key]);
  assert.deepEqual(Object.keys(JSON.parse(state.local[key])).sort(), [
    "ciphertext",
    "iv",
    "salt",
    "version",
  ]);
  assert.equal(state.cookies, "");
  assert.deepEqual(state.session, {});
  assert.deepEqual(state.indexed, []);
  assert.deepEqual(state.cache, []);
  assert(
    state.scripts.every((src) => src.startsWith(origin + base + "assets/")),
  );
  for (const secret of [phrase, marker, "DEMOUSD"])
    assert(!JSON.stringify(state).includes(secret));
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
}
async function unlock(p) {
  await p.locator("[name=phrase]").fill(phrase);
  await button(p, "Unlock").click();
  await p.locator("nav").waitFor();
}
async function run(width, zone) {
  const p = await profile(width, zone);
  await p.locator("[name=phrase]").fill(phrase);
  await p.locator("[name=repeat]").fill(phrase);
  await button(p, "Create journal").click();
  await p.locator("nav").waitFor();
  assert.equal(await p.getByText("Capital", { exact: true }).count(), 0);
  assert.equal(await button(p, "Add trade").count(), 0);
  await button(p, "Import CSV").click();
  const raw = [
    "Time,Contract,Side,Filled/Remaining,Exec.Price,Trading Fees,Cashflow,Realised P&L,Net P&L,Order ID,Status",
    "2025-11-11 12:00:00+00:00,DEMOUSD,buy,2/0,100,1,0,0,-1,a," + note,
    "2025-11-12 12:00:00+00:00,DEMOUSD,sell,2/0,110,1,20,20,19,b,closed",
  ].join("\n");
  const csv = raw;
  const upload = async () =>
    p
      .locator("input[type=file]")
      .setInputFiles({
        name: "test.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csv),
      });
  if (width === 375) {
    await button(p, "Paste data").click();
    await p.locator("textarea").fill(csv.replaceAll(",", "\t"));
    await button(p, "Preview pasted data").click();
  } else await upload();
  assert.equal(await button(p, "Import 2 filled orders").count(), 0);
  await p.getByLabel("CSV currency").selectOption("USD");
  await p.getByLabel("DEMOUSD units per contract").fill("1");
  for (const box of await p.getByRole("checkbox").all()) await box.check();
  await button(p, "Import 2 filled orders").click();
  await button(p, "Review month").click();
  await p.locator(".calendar button.positive").waitFor();
  assert.equal(
    await p.locator(".metrics strong").first().innerText(),
    "1530.00",
  );
  await p.getByLabel("Reporting currency").selectOption("USD");
  await p.getByText("18.00", { exact: true }).first().waitFor();
  await p.locator(".calendar button.positive").click();
  await p.getByText("Win", { exact: true }).waitFor();
  await p.locator("summary").click();
  await p.getByText(new RegExp(marker)).waitFor();
  assert.equal(await p.locator("#note-probe").count(), 0);
  await inspect(p);
  await p.reload();
  await unlock(p);
  await p.getByText("Win", { exact: true }).waitFor();
  for (const name of ["Import", "Monthly", "Settings"]) {
    await p.locator("nav").getByText(name).click();
    await p.reload();
    await unlock(p);
    await p.locator("h1").filter({ hasText: name }).waitFor();
    if (name === "Monthly")
      assert.equal(
        await p.locator(".metrics strong").first().innerText(),
        "18.00",
      );
    await inspect(p);
  }
  const download = p.waitForEvent("download");
  await button(p, "Export encrypted backup").click();
  const bytes = await readFile(await (await download).path());
  await p.waitForFunction(
    ([k, v]) => localStorage.getItem(k) === v,
    [key, bytes.toString()],
  );
  const fresh = await profile(width, zone);
  await button(fresh, "Restore encrypted backup").click();
  await fresh.locator("input[type=file]").setInputFiles({
    name: "example.journal",
    mimeType: "application/octet-stream",
    buffer: bytes,
  });
  await fresh.locator("[name=phrase]").fill(phrase);
  await button(fresh, "Preview backup").click();
  await fresh.getByText(/1 closed trades/).waitFor();
  assert.equal(await saved(fresh), null);
  await fresh.getByRole("checkbox").check();
  await button(fresh, "Confirm restore").click();
  await fresh.getByText("Win", { exact: true }).waitFor();
  await inspect(fresh);
  const before = await saved(fresh);
  await fresh.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await fresh.getByLabel("Reporting currency").selectOption("INR");
  await fresh.getByText(/Unsaved change/).waitFor();
  assert.equal(
    await fresh.getByLabel("Reporting currency").inputValue(),
    "USD",
  );
  assert((await saved(fresh)) === before);
  await button(fresh, "Lock journal").click();
  await fresh.getByText("Unlock journal").waitFor();
  await p.clock.fastForward(901000);
  await p.getByText("Unlock journal").waitFor();
  for (const page of [p, fresh]) {
    assert(
      !(await page
        .locator("body")
        .innerText()
        .then((text) => text.includes(marker))),
    );
    await page.context().close();
  }
  console.log("Passed", width, zone);
}
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  await run(1280, "Asia/Kolkata");
  await run(375, "America/New_York");
  assert.deepEqual(failures, []);
  console.log("Static GETs only:", requests.length, [...new Set(requests)]);
} finally {
  await browser?.close();
  await server.close();
}
