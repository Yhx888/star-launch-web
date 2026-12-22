import type { FlightGame, GameEvent } from "../game/application";
import type { FlightScene } from "../render/scene";
import { byId, createHud } from "../ui/hud";
import { createShell } from "../ui/shell";
import { attachDiagnostics } from "./diagnostics";
import { FrameLoop } from "./frameLoop";

const buttons = {
  "enter-button": "EnterLaunch", "orbit-button": "Orbit", "stage-button": "Space",
  "autopilot-button": "KeyA", "time-button": "KeyT", "pause-button": "Escape",
  "map-button": "KeyM", "burn-legend": "Burn", "help-button": "Help",
  "close-help-button": "CloseHelp", "resume-button": "Resume",
  "recover-button": "Recover", "restart-button": "Restart"
};

export function mountBrowser(
  canvas: HTMLCanvasElement, game: FlightGame, scene: FlightScene,
  saveOrbit: (apoapsis: number) => void
) {
  const listeners = new AbortController();
  const { signal } = listeners;
  const hud = createHud();
  const shell = createShell(game.orbitUnlocked);
  const sim = game.session.sim;
  let visualTime = 0;
  let firstFrame = true;
  let inspect: ReturnType<typeof attachDiagnostics> | undefined;

  function handle(event?: GameEvent): void {
    if (!event) return;
    if (event === "recovered") shell.update(game.screen, game.mapMode, sim.controls);
    if (event === "orbit") saveOrbit(sim.state.orbit.apoapsis);
    if (["restored", "recovered", "restarted", "enteredOrbit"].includes(event)) scene.resetFlightVisuals();
    shell.report(event, sim.config.stages[sim.state.currentStage]!.name);
  }

  const loop = new FrameLoop(window, delta => {
    const before = sim.state.elapsed;
    const advancing = delta > 0 && game.running;
    const meter = inspect?.begin(advancing);
    handle(game.advance(delta));
    meter?.afterPhysics();
    const frame = game.frame();
    meter?.afterPrediction();
    if (game.running) visualTime += Math.min(delta, 0.1);
    scene.update(frame, visualTime, game.screen === "title");
    meter?.afterRender();
    hud(frame, scene);
    if (firstFrame) {
      canvas.ariaBusy = "false";
      firstFrame = false;
    }
    if (advancing) inspect?.finish(delta, before, frame);
    return game.running;
  });

  function command(code: string, pressed = true): void {
    if (loop.blocked && code !== "Blur") return;
    handle(game.command(code, pressed));
    if (scene.mapMode !== game.mapMode) scene.toggleMapMode();
    if (scene.burnPreview !== game.burnPreview) scene.toggleBurnPreview();
    shell.update(game.screen, game.mapMode, sim.controls);
    loop.invalidate();
  }

  for (const [id, code] of Object.entries(buttons)) {
    byId(id).addEventListener("click", () => command(code), { signal });
  }
  window.addEventListener("keydown", event => {
    if (!/^(Arrow(Up|Down|Left|Right)|Space|Escape|Key[AMRT])$/.test(event.code)) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    event.preventDefault();
    if (!event.repeat) command(event.code);
  }, { signal });
  window.addEventListener("keyup", event => {
    if (event.code.startsWith("Arrow")) command(event.code, false);
  }, { signal });
  window.addEventListener("blur", () => command("Blur"), { signal });

  function resize(): void {
    if (loop.blocked) return;
    scene.resize();
    loop.invalidate();
  }

  function dispose(): void {
    if (signal.aborted) return;
    listeners.abort();
    loop.dispose();
    shell.dismiss();
    scene.dispose();
  }

  window.addEventListener("resize", resize, { signal });
  window.addEventListener("pagehide", event => {
    if (!event.persisted) return dispose();
    loop.suspend("cache", true);
    command("Blur");
  }, { signal });
  window.addEventListener("pageshow", () => {
    loop.suspend("cache", false);
    resize();
  }, { signal });
  document.addEventListener("visibilitychange", () => {
    loop.suspend("hidden", document.hidden);
    if (document.hidden) command("Blur");
    else resize();
  }, { signal });
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    loop.suspend("graphics", true);
    command("Blur");
    shell.notify("图形设备中断 · 飞行已挂起");
  }, { signal });
  canvas.addEventListener("webglcontextrestored", () => {
    // Three.js 已先恢复 GPU 对象，保留当前飞行和轨道检查点。
    loop.suspend("graphics", false);
    resize();
    shell.notify("图形设备已恢复");
  }, { signal });

  shell.update(game.screen, game.mapMode, sim.controls);
  loop.suspend("hidden", document.hidden);
  loop.invalidate();
  if (["localhost", "127.0.0.1"].includes(location.hostname)) inspect = attachDiagnostics(game, scene, loop, signal);
  return { dispose };
}
