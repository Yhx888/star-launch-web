const { chromium } = require("playwright");
const { execSync, spawn } = require("child_process");
const path = require("path");

const PORT = 4173;
const DIR = __dirname;

async function waitForServer(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

(async () => {
  const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], {
    cwd: DIR, shell: true, stdio: "ignore", detached: true
  });

  const ready = await waitForServer(`http://127.0.0.1:${PORT}`, 15000);
  if (!ready) { console.log("[FAIL] server not ready"); process.exit(1); }
  console.log("[OK] server ready");

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", (err) => errors.push(err.message));

  const shot = async (name) => {
    await page.screenshot({ path: path.join(DIR, "screenshots", `${name}.png`) });
    console.log(`[shot] ${name}`);
  };

  try {
    await page.goto(`http://127.0.0.1:${PORT}`, { waitUntil: "networkidle", timeout: 15000 });
    await page.waitForTimeout(1000);
    await shot("01-gate");

    await page.click("#enter-button");
    await page.waitForTimeout(500);
    await shot("02-help");

    await page.click("#close-help-button");
    await page.waitForTimeout(500);
    await shot("03-ready");

    await page.keyboard.press("Space");
    await page.waitForTimeout(3000);
    await shot("04-ascent");

    await page.keyboard.press("KeyA");
    await page.waitForTimeout(10000);
    await shot("05-autopilot");

    await page.click("#map-button");
    await page.waitForTimeout(2000);
    await shot("06-map");

    await page.click("#map-button");
    await page.waitForTimeout(500);

    const hud = await page.evaluate(() => {
      const g = (id) => document.getElementById(id)?.textContent ?? "?";
      return { alt: g("altitude"), speed: g("speed"), phase: g("phase-name"), throttle: g("throttle-value"), dp: g("dynamic-pressure"), apo: g("apoapsis"), per: g("periapsis") };
    });
    console.log("[HUD]", JSON.stringify(hud));
    console.log("[errors]", errors.length ? errors.join(" | ") : "none");
  } catch (e) {
    console.error("[FAIL]", e.message);
  } finally {
    await browser.close();
    process.kill(-server.pid);
  }
})();
