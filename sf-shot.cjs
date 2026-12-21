// 驱动游戏：进入发射台 → 点火 → 观察轨迹（截图）
const { chromium } = require("playwright");

const url = process.argv[2] ?? "http://127.0.0.1:4173";
const outDir = process.argv[3] ?? "C:/Users/YHX/AppData/Local/Temp/opencode";
const phase = process.argv[4] ?? "launch"; // launch | low | high | orbit | free
(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") errors.push(`[${msg.type()}] ${msg.text()}`);
  });
  page.on("pageerror", (err) => errors.push(`[pageerror] ${err.message}`));

  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  const enter = page.locator("#enter-button");
  if (await enter.isVisible()) {
    await enter.click();
    await page.waitForTimeout(800);
    const closeHelp = page.locator("#close-help-button");
    if (await closeHelp.isVisible()) await closeHelp.click();
  }

  await page.waitForFunction(() => "starLaunchDebug" in window);
  await page.evaluate(() => {
    const { simulator } = window.starLaunchDebug;
    simulator.ignite();
    simulator.controls.autopilot = true;
  });

  const waitSeconds = { launch: 6, low: 30, high: 130, orbit: 260, free: 320 }[phase] ?? 6;
  if (phase !== "moon") await page.waitForTimeout(waitSeconds * 1000);
  if (phase === "moon") {
    // 等待模拟时间到达 7950s（月球最近点附近）
    await page.evaluate(() => new Promise((resolve) => {
      const { simulator } = window.starLaunchDebug;
      const deadline = Date.now() + 300000;
      const tick = () => {
        if (simulator.state.elapsed >= 7950 || simulator.state.landed || Date.now() > deadline) resolve();
        else setTimeout(tick, 200);
      };
      tick();
    }));
  }

  await page.evaluate(() => { window.starLaunchDebug.scene.mapMode = false; });
  await page.waitForTimeout(600);

  await page.screenshot({ path: `${outDir}/sf-${phase}.png` });

  const telemetry = await page.evaluate(() => {
    const s = window.starLaunchDebug.simulator.state;
    return {
      altitudeKm: +(s.altitude / 1000).toFixed(1),
      speed: Math.round(Math.hypot(s.velocity.x, s.velocity.y)),
      stage: s.currentStage + 1,
      ignited: s.ignited,
      throttle: Math.round(s.throttle * 100),
      apo: +(s.orbit.apoapsis / 1000).toFixed(1),
      per: +(s.orbit.periapsis / 1000).toFixed(1),
      phase: window.starLaunchDebug.simulator.mission.phase,
      landed: s.landed,
      crashed: s.crashed
    };
  });
  console.log("telemetry:", JSON.stringify(telemetry));
  console.log("console errors:", errors.length ? errors.join("\n") : "none");
  await browser.close();
})().catch((err) => { console.error("FAILED:", err.message); process.exit(1); });
