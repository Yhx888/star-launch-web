import type { FlightGame } from "../game/application";
import type { SceneFrame } from "../game/prediction";
import { replayFlight } from "../game/session";
import type { FlightScene } from "../render/scene";
import type { FrameLoop } from "./frameLoop";

function emptyStats() {
  return { frames: 0, map: 0, loss: 0, missing: 0, stale: 0, recovered: 0,
    maxCenter: 0, maxLengthError: 0, maxPathError: 0, maxBounds: 0, maxGeometries: 0 };
}

// 固定内存统计 0.1 ms 桶，极端长帧单独保留原始峰值。
class FrameIntervals {
  private readonly bins = new Uint32Array(10001);
  private seconds = 0;
  private max = 0;
  private longFrames = 0;

  add(delta: number): void {
    this.seconds += delta;
    const ms = delta * 1000;
    this.max = Math.max(this.max, ms);
    if (ms > 1000 / 30 + 0.1) this.longFrames++;
    const bin = Math.min(this.bins.length - 1, Math.round(ms * 10));
    this.bins[bin]!++;
  }

  report(frames: number) {
    const percentile = (q: number) => {
      let left = Math.ceil(frames * q);
      for (let i = 0; i < this.bins.length - 1; i++) {
        left -= this.bins[i]!;
        if (left <= 0) return i / 10;
      }
      return this.max;
    };
    return { seconds: this.seconds, fps: this.seconds ? frames / this.seconds : 0, max: this.max,
      p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), longFrames: this.longFrames };
  }
}

/** 本机测试沿用正式帧循环、HUD、事件与游戏输入，只切换时间来源。 */
export function attachDiagnostics(game: FlightGame, scene: FlightScene, loop: FrameLoop, signal: AbortSignal) {
  const { session } = game;
  const { sim } = session;
  let stats = emptyStats();
  let lastFrame = -1;
  let mode: "off" | "manual" | "real" = "off";
  let intervals: FrameIntervals | undefined;
  function start(next: typeof mode) {
    loop.setManual(next === "manual");
    stats = emptyStats();
    lastFrame = -1;
    mode = next;
    intervals = mode === "real" ? new FrameIntervals() : undefined;
  }
  const debug = {
    simulator: sim, scene, session, game,
    get stats() { return { ...stats, realTime: intervals?.report(stats.frames) }; },
    get suspended() { return loop.blocked; },
    setManual(active: boolean) {
      start(active ? "manual" : "off");
    },
    measure(active: boolean) {
      if (active) start("real");
      else if (mode === "real") mode = "off";
    },
    step(count = 1, until?: (game: FlightGame) => boolean) {
      if (!Number.isInteger(count) || count < 0 || count > 18_000) throw new Error("逐帧数量无效");
      for (let i = 0; i < count && game.running && !until?.(game); i++) {
        loop.step();
      }
      return { ...stats };
    },
    replay: (tape: unknown) => replayFlight(sim.config, tape).snapshot()
  };
  Object.assign(window, { starLaunchDebug: debug });
  signal.addEventListener("abort", () => {
    if (Reflect.get(window, "starLaunchDebug") === debug) Reflect.deleteProperty(window, "starLaunchDebug");
  }, { once: true });

  return (delta: number, before: number, frame: SceneFrame) => {
    if (mode === "off") return;
    intervals?.add(delta);
    const check = scene.inspectFrame(sim.state);
    stats.frames++;
    if (scene.mapMode) stats.map++;
    if (check.loss || check.frame === lastFrame) stats.loss++;
    if (check.missing) stats.missing++;
    if (check.stale || scene.forecast !== frame.primary) stats.stale++;
    if (sim.state.elapsed < before) stats.recovered++;
    stats.maxCenter = Math.max(stats.maxCenter, check.centerError);
    stats.maxLengthError = Math.max(stats.maxLengthError, check.lengthError);
    stats.maxPathError = Math.max(stats.maxPathError, check.pathError);
    stats.maxBounds = Math.max(stats.maxBounds, check.mapExtent);
    stats.maxGeometries = Math.max(stats.maxGeometries, check.geometries);
    lastFrame = check.frame;
  };
}
