import type { FlightGame } from "../game/application";
import type { SceneFrame } from "../game/prediction";
import { replayFlight } from "../game/session";
import type { FlightScene } from "../render/scene";
import type { FrameLoop } from "./frameLoop";

function emptyStats() {
  return { frames: 0, map: 0, loss: 0, missing: 0, stale: 0, recovered: 0,
    maxCenter: 0, maxLengthError: 0, maxPathError: 0, maxBounds: 0, maxGeometries: 0 };
}

interface Stall {
  gap: number;
  phase: string;
  map: boolean;
  elapsed: number;
  between?: number;
  priorWork?: number;
  physics: number;
  prediction: number;
  render: number;
  hud: number;
  inspect: number;
}

// rAF 的间隔包含上一次回调后的等待。保留相邻两帧的工作量，避免把整段空档归到本帧。
class FrameIntervals {
  private start = 0;
  private advanced = 0;
  private forecast = 0;
  private submitted = 0;
  private priorEnd?: number;
  private priorWork?: number;
  private readonly stalls: Stall[] = [];
  private readonly work = { max: 0, overBudget: 0, physics: 0, prediction: 0, render: 0, hud: 0, inspect: 0 };
  private readonly costs = new Uint32Array(1001);
  private readonly bins = new Uint32Array(10001);
  private seconds = 0;
  private max = 0;
  private longFrames = 0;

  begin(active: boolean) {
    if (!active) {
      this.priorEnd = this.priorWork = undefined;
      return;
    }
    this.start = performance.now();
    return this;
  }

  afterPhysics() { this.advanced = performance.now(); }
  afterPrediction() { this.forecast = performance.now(); }
  afterRender() { this.submitted = performance.now(); }

  add(delta: number, phase: string, map: boolean, elapsed: number, hudEnd: number): void {
    const end = performance.now();
    const physics = this.advanced - this.start;
    const prediction = this.forecast - this.advanced;
    const render = this.submitted - this.forecast;
    const hud = hudEnd - this.submitted;
    const inspect = end - hudEnd;
    const cost = end - this.start;
    const w = this.work;
    w.max = Math.max(w.max, cost);
    w.physics = Math.max(w.physics, physics);
    w.prediction = Math.max(w.prediction, prediction);
    w.render = Math.max(w.render, render);
    w.hud = Math.max(w.hud, hud);
    w.inspect = Math.max(w.inspect, inspect);
    if (cost > 1000 / 60) w.overBudget++;
    this.costs[Math.min(this.costs.length - 1, Math.round(cost * 10))]!++;

    this.seconds += delta;
    const ms = delta * 1000;
    this.max = Math.max(this.max, ms);
    if (ms > 1000 / 30 + 0.1) {
      this.longFrames++;
      const between = this.priorEnd === undefined ? undefined : this.start - this.priorEnd;
      this.stalls.push({ gap: ms, phase, map, elapsed, between, priorWork: this.priorWork,
        physics, prediction, render, hud, inspect });
      // 保留最大的十六次间隔，并按发生顺序输出，便于和输入回放对照。
      if (this.stalls.length > 16) {
        let min = 0;
        for (let i = 1; i < this.stalls.length; i++) if (this.stalls[i]!.gap < this.stalls[min]!.gap) min = i;
        this.stalls.splice(min, 1);
      }
    }
    this.priorEnd = end;
    this.priorWork = cost;
    this.bins[Math.min(this.bins.length - 1, Math.round(ms * 10))]!++;
  }
  report(frames: number) {
    const percentile = (q: number, bins = this.bins, max = this.max) => {
      let left = Math.ceil(frames * q);
      for (let i = 0; i < bins.length - 1; i++) {
        left -= bins[i]!;
        if (left <= 0) return i / 10;
      }
      return max;
    };
    return { seconds: this.seconds, fps: this.seconds ? frames / this.seconds : 0, max: this.max,
      p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), longFrames: this.longFrames,
      work: { ...this.work, p95: percentile(.95, this.costs, this.work.max), p99: percentile(.99, this.costs, this.work.max) },
      stalls: this.stalls.map(item => ({ ...item })) };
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

  function finish(delta: number, before: number, frame: SceneFrame) {
    if (mode === "off") return;
    const hudEnd = mode === "real" ? performance.now() : 0;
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
    if (mode === "real") intervals?.add(delta, sim.moonAutopilot.phase, scene.mapMode, sim.state.elapsed, hudEnd);
  }
  return { begin: (active: boolean) => mode === "real" ? intervals?.begin(active) : undefined, finish };
}
