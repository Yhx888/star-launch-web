import type { FlightGame } from "../game/application";
import { replayFlight } from "../game/session";
import type { FlightScene } from "../render/scene";
import type { FrameLoop } from "./frameLoop";

function emptyStats() {
  return { frames: 0, map: 0, loss: 0, missing: 0, stale: 0, recovered: 0,
    maxCenter: 0, maxLengthError: 0, maxBounds: 0, maxGeometries: 0 };
}

/** 本机测试沿用正式帧循环、HUD、事件与游戏输入，只切换时间来源。 */
export function attachDiagnostics(game: FlightGame, scene: FlightScene, loop: FrameLoop, signal: AbortSignal) {
  const { session } = game;
  const { sim } = session;
  let stats = emptyStats();
  let lastFrame = -1;
  const debug = {
    simulator: sim, scene, session, game,
    get stats() { return { ...stats }; },
    get suspended() { return loop.blocked; },
    setManual(active: boolean) {
      loop.setManual(active);
      stats = emptyStats();
      lastFrame = -1;
    },
    step(count = 1, until?: (game: FlightGame) => boolean) {
      if (!Number.isInteger(count) || count < 0 || count > 18_000) throw new Error("逐帧数量无效");
      for (let i = 0; i < count && game.running && !until?.(game); i++) {
        const before = sim.state.elapsed;
        loop.step();
        const check = scene.inspectFrame(sim.state);
        stats.frames++;
        if (scene.mapMode) stats.map++;
        if (check.loss || check.frame === lastFrame) stats.loss++;
        if (check.missing) stats.missing++;
        if (check.stale || scene.forecast !== game.frame().primary) stats.stale++;
        if (sim.state.elapsed < before) stats.recovered++;
        stats.maxCenter = Math.max(stats.maxCenter, check.centerError);
        stats.maxLengthError = Math.max(stats.maxLengthError, check.lengthError);
        stats.maxBounds = Math.max(stats.maxBounds, check.mapExtent);
        stats.maxGeometries = Math.max(stats.maxGeometries, check.geometries);
        lastFrame = check.frame;
      }
      return { ...stats };
    },
    replay: (tape: unknown) => replayFlight(sim.config, tape).snapshot()
  };
  Object.assign(window, { starLaunchDebug: debug });
  signal.addEventListener("abort", () => {
    if (Reflect.get(window, "starLaunchDebug") === debug) Reflect.deleteProperty(window, "starLaunchDebug");
  }, { once: true });
}
