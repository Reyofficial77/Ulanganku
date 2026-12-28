// UI-only smoke test. API responses are mocked; production authentication is unchanged.
// Install Playwright and Chromium locally, or set PLAYWRIGHT_MODULE to its module path.
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const port = 18443;
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { stdio: "pipe" });
let browser;
try {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    if (server.exitCode !== null) throw new Error("Vite stopped before becoming ready");
    await delay(250);
  }
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  let hidden = false;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    let data = {};
    if (url.pathname === "/api/me") data = { user: { id: "test", name: "Guru Uji", email: "test@example.test", picture: null } };
    if (url.pathname === "/api/dashboard-content") data = { hideAds: hidden, announcements: [{ id: "a", title: "Maintenance", body: "**Jadwal** pemeliharaan", severity: "maintenance" }], ad: hidden ? null : { id: "b", title: "Iklan Uji", body: "Informasi" } };
    if (url.pathname === "/api/dashboard-content/preferences") { hidden = true; data = { ok: true }; }
    if (url.pathname === "/api/ai/conversions") data = { claims: [] };
    if (url.pathname === "/api/ai/sessions") data = route.request().method() === "POST" ? { session: { id: "session-1", title: "Soal" } } : { sessions: [] };
    if (url.pathname === "/api/ai/credits") data = { limit: 1000, used: 0, paid: 0, remaining: 1000, school: false, schoolBalance: 0 };
    if (url.pathname === "/api/ai/sessions/session-1/messages") data = { answer: "Contoh soal", credits: { limit: 1000, used: 1, paid: 0, remaining: 999, school: false } };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(data) });
  });
  await page.goto(`${base}/dashboard/ai`);
  await page.getByRole("heading", { name: "Maintenance" }).waitFor();
  await page.getByRole("dialog").getByText("Tutup", { exact: true }).click();
  await page.getByRole("heading", { name: "Iklan Uji" }).waitFor();
  await page.getByLabel("Jangan tampilkan iklan").check();
  await page.getByPlaceholder("Tulis pesan...").fill("Buat soal matematika");
  await page.getByRole("button", { name: "Kirim" }).click();
  await page.getByText("Contoh soal").waitFor();
  assert.equal(hidden, true);
  console.log("PASS: dashboard AI, announcement, ad preference and chat UI (mock API)");
} finally {
  await browser?.close();
  server.kill();
}
