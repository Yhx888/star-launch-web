import { CircleHelp, createIcons, FastForward, Gauge, Orbit, Pause, Play, RefreshCw, Rocket, RotateCcw } from "lucide";
import rocketConfig from "./data/rocket.json";
import { FlightSession, replayFlight } from "./game/session";
import { FixedStepSimulator } from "./game/simulator";
import { loadProgress, saveBestOrbit } from "./game/storage";
import { FlightScene } from "./render/scene";
import { byId, createHud } from "./ui/hud";
import "./styles.css";

createIcons({ icons: { CircleHelp, FastForward, Gauge, Orbit, Pause, Play, RefreshCw, Rocket, RotateCcw } });

const canvas = byId<HTMLCanvasElement>("space-canvas");
const scene = new FlightScene(canvas, rocketConfig);
const simulator = new FixedStepSimulator(rocketConfig);
const session = new FlightSession(simulator);
const progress = loadProgress();
let started = false;
let lastTime = performance.now();
let noticeUntil = 0;
let pausedBeforeHelp = false;

const updateHud = createHud();
const ui = {
  stage: byId<HTMLButtonElement>("stage-button"),
  time: byId<HTMLButtonElement>("time-button"),
  autopilot: byId<HTMLButtonElement>("autopilot-button"),
  notice: byId("notice"),
  launchGate: byId("launch-gate"),
  pauseMenu: byId("pause-menu")
};
byId<HTMLButtonElement>("orbit-button").hidden = !progress.freeFlightUnlocked;

function showNotice(text: string, duration = 2_400): void {
  ui.notice.textContent = text;
  ui.notice.style.opacity = "1";
  noticeUntil = performance.now() + duration;
}

function togglePause(force?: boolean): void {
  if (force !== simulator.paused) session.input("Escape");
  if (simulator.paused) clearKeyIndicators();
  ui.pauseMenu.hidden = !simulator.paused;
  byId("pause-button").setAttribute("aria-label", simulator.paused ? "继续" : "暂停");
}

function openHelp(): void {
  clearKeyIndicators();
  pausedBeforeHelp = simulator.paused;
  if (!simulator.paused) session.input("Escape");
  byId<HTMLElement>("help-menu").hidden = false;
}

function closeHelp(): void {
  byId<HTMLElement>("help-menu").hidden = true;
  if (simulator.paused !== pausedBeforeHelp) session.input("Escape");
}

function animate(time: number): void {
  const delta = (time - lastTime) / 1_000;
  lastTime = time;
  const event = started ? session.advance(delta) : undefined;
  if (event === "orbit") {
    saveBestOrbit(simulator.state.orbit.apoapsis);
    showNotice("稳定轨道达成 · 环绕飞行已解锁", 5_000);
  } else if (event === "landed") {
    showNotice("月面软着陆成功 · 任务完成", 6_000);
  } else if (event === "recovered") {
    scene.resetFlightVisuals();
    showNotice("航迹已恢复至最近检查点", 3_200);
  }
  const frame = session.frame(scene.burnPreview);
  scene.update(frame, time / 1_000, !started);
  updateHud(frame, scene);
  if (time > noticeUntil) ui.notice.style.opacity = "0";
  requestAnimationFrame(animate);
}

function setKeyIndicator(code: string, active: boolean): void {
  const ids: Record<string, string> = {
    ArrowUp: "key-up",
    ArrowDown: "key-down",
    ArrowLeft: "key-left",
    ArrowRight: "key-right"
  };
  const id = ids[code];
  if (id) byId(id).classList.toggle("active", active);
}

function clearKeyIndicators(): void {
  for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) setKeyIndicator(key, false);
}

window.addEventListener("blur", () => {
  session.input("Blur");
  clearKeyIndicators();
});

window.addEventListener("keydown", (event) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
  if (!started || event.repeat && ["Space", "KeyA", "Escape", "KeyR", "KeyT", "KeyM"].includes(event.code)) return;
  if (!byId<HTMLElement>("help-menu").hidden) {
    if (event.code === "Escape") closeHelp();
    return;
  }
  if (event.code === "Escape") {
    togglePause();
    return;
  }
  if (event.code === "KeyM" && !simulator.paused) byId("map-button").click();
  if (simulator.paused || (simulator.state.landed && event.code !== "KeyR")) return;
  if (event.code.startsWith("Arrow")) {
    if (!event.repeat) session.input(event.code);
    setKeyIndicator(event.code, true);
  }
  if (event.code === "KeyA") ui.autopilot.click();
  if (event.code === "Space") ui.stage.click();
  if (event.code === "KeyT") ui.time.click();
  if (event.code === "KeyR") {
    session.input("KeyR");
    scene.resetFlightVisuals();
    showNotice("已返回最近检查点");
  }
});

window.addEventListener("keyup", (event) => {
  if (!event.code.startsWith("Arrow")) return;
  session.input(event.code, false);
  setKeyIndicator(event.code, false);
});

byId("enter-button").addEventListener("click", () => {
  started = true;
  ui.launchGate.classList.add("hidden");
  byId("map-button").hidden = false;
  showNotice("飞行指引已开启");
  openHelp();
});
byId("orbit-button").addEventListener("click", () => {
  started = true;
  session.input("Orbit");
  scene.resetFlightVisuals();
  ui.launchGate.classList.add("hidden");
  byId("map-button").hidden = false;
  showNotice("稳定轨道 · 自由飞行");
});
ui.stage.addEventListener("click", () => {
  if (simulator.paused || !started) return;
  if (simulator.state.currentStage >= rocketConfig.stages.length - 1 && simulator.state.ignited) {
    showNotice("已是最末级 · 无需再分离");
    return;
  }
  session.input("Space");
  showNotice(simulator.state.ignited ? `${rocketConfig.stages[simulator.state.currentStage]?.name}点火` : "级段分离完成");
});
ui.autopilot.addEventListener("click", () => {
  if (simulator.paused || !started) return;
  session.input("KeyA");
  showNotice(simulator.controls.autopilot ? "自动驾驶已接管" : "已切换手动驾驶");
});
byId("pause-button").addEventListener("click", () => togglePause());
byId("help-button").addEventListener("click", openHelp);
byId("map-button").addEventListener("click", () => {
  scene.toggleMapMode();
  byId("map-button").setAttribute("aria-pressed", String(scene.mapMode));
  byId("map-mode-label").textContent = scene.mapMode ? "火箭" : "地图";
});
byId("burn-legend").addEventListener("click", () => scene.toggleBurnPreview());
byId("close-help-button").addEventListener("click", closeHelp);
ui.time.addEventListener("click", () => {
  if (simulator.paused || !started) return;
  if (simulator.controls.autopilot) {
    showNotice("自动驾驶正在调速，按 A 切回手动");
  } else if (simulator.mission.freeFlight) {
    session.input("KeyT");
  } else {
    showNotice("稳定入轨后可调整时间倍率");
  }
});
byId("resume-button").addEventListener("click", () => togglePause(false));
byId("recover-button").addEventListener("click", () => { session.input("KeyR"); scene.resetFlightVisuals(); togglePause(false); });
byId("restart-button").addEventListener("click", () => {
  session.input("Restart");
  scene.resetFlightVisuals();
  scene.mapMode = false;
  scene.burnPreview = false;
  byId("map-button").setAttribute("aria-pressed", "false");
  byId("map-mode-label").textContent = "地图";
  togglePause(false);
});

window.addEventListener("resize", scene.resize);
window.addEventListener("beforeunload", () => { scene.dispose(); }, { once: true });

// 仅本机开发地址暴露调试句柄：浏览器端到端验收脚本需要直接驱动仿真控制
if (["localhost", "127.0.0.1"].includes(location.hostname)) {
  Object.assign(window, { starLaunchDebug: {
    simulator, scene, session,
    replay: (tape: ReturnType<FlightSession["stop"]>) => replayFlight(rocketConfig, tape).snapshot()
  } });
}

requestAnimationFrame(animate);
