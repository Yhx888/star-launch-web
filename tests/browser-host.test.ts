import { afterEach, expect, test, vi } from "vitest";
import config from "../src/data/rocket.json";
import { FlightGame } from "../src/game/application";
import { mountBrowser } from "../src/platform/browser";
import type { FlightScene } from "../src/render/scene";

// 挂载正式宿主和事件监听器，只替换界面和显卡。复用相同事件源才能发现旧实例残留。
const shellUpdate = vi.hoisted(() => vi.fn());
const buttons = vi.hoisted(() => new Map<string, EventTarget>());
vi.mock("../src/ui/hud", () => ({
  createHud: () => vi.fn(),
  byId(id: string) {
    if (!buttons.has(id)) buttons.set(id, new EventTarget());
    return buttons.get(id);
  }
}));
vi.mock("../src/ui/shell", () => ({
  createShell: () => ({ update: shellUpdate, notify: vi.fn(), dismiss: vi.fn(), report: vi.fn() })
}));

afterEach(() => {
  shellUpdate.mockClear();
  buttons.clear();
  vi.unstubAllGlobals();
});

function page(hostname = "localhost") {
  let sequence = 0;
  const pending = new Map<number, FrameRequestCallback>();
  const win = Object.assign(new EventTarget(), {
    requestAnimationFrame(callback: FrameRequestCallback) {
      pending.set(++sequence, callback);
      return sequence;
    },
    cancelAnimationFrame(id: number) { pending.delete(id); }
  });
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const canvas = Object.assign(new EventTarget(), { ariaBusy: "true" });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("location", { hostname });
  const key = (code: string, options = {}) => win.dispatchEvent(Object.assign(new Event("keydown"), { code, ...options }));
  const click = (id: string) => buttons.get(id)!.dispatchEvent(new Event("click"));
  const hide = (persisted: boolean) => win.dispatchEvent(Object.assign(new Event("pagehide"), { persisted }));
  function flush(now: number) {
    expect(pending.size).toBe(1);
    const [frame] = pending.values();
    pending.clear();
    frame!(now);
  }
  function mount(enter = true) {
    const game = new FlightGame(config, false);
    let submitted = 0;
    const scene = {
      mapMode: false, burnPreview: false, update: vi.fn(), resize: vi.fn(), dispose: vi.fn(), resetFlightVisuals: vi.fn(),
      toggleMapMode() { this.mapMode = !this.mapMode; },
      inspectFrame: vi.fn(() => ({
        frame: ++submitted, loss: false, stale: false, missing: false, centerError: 0, lengthError: 0, pathError: 0.003, mapExtent: 0, geometries: 7
      }))
    };
    const host = mountBrowser(canvas as HTMLCanvasElement, game, scene as unknown as FlightScene, vi.fn());
    if (enter) {
      click("enter-button");
      click("close-help-button");
    }
    const debug = Reflect.get(win, "starLaunchDebug") as {
      measure(active: boolean): void; setManual(active: boolean): void; step(n: number): void;
      stats: { frames: number; maxPathError: number; realTime?: {
        seconds: number; fps: number; p95: number; max: number; longFrames: number;
        work: { max: number; overBudget: number };
        stalls: { gap: number; between?: number; phase: string; priorWork?: number; render: number }[]
      } };
    };
    return { sim: game.session.sim, scene, host, debug };
  }
  return { win, doc, canvas, pending, key, click, hide, flush, mount };
}

test("画布首次提交首页场景后才展示入口，后台打开时不会提前就绪", () => {
  const { canvas, doc, mount, flush, pending } = page();
  doc.hidden = true;
  const { host, scene } = mount(false);
  expect(pending.size).toBe(0);
  expect(canvas.ariaBusy).toBe("true");
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  scene.update.mockImplementationOnce(() => expect(canvas.ariaBusy).toBe("true"));
  flush(0);
  expect(scene.update).toHaveBeenCalledWith(expect.anything(), 0, true);
  expect(canvas.ariaBusy).toBe("false");
  expect(pending.size).toBe(0);
  host.dispose();
});

test("持键时显卡中断、页面隐藏和缓存重叠，恢复前阻断命令，首帧不追赶", () => {
  const { win, doc, canvas, pending, key, click, hide, flush, mount } = page();
  const { sim, scene, host } = mount();
  click("stage-button");
  key("ArrowRight");
  flush(100);
  flush(120);
  expect(sim.state.altitude).toBeGreaterThan(0);
  expect(sim.controls.turnRight).toBe(true);
  expect(canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }))).toBe(false);
  expect(sim.controls.turnRight).toBe(false);
  const snapshot = sim.snapshot();
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  hide(true);
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  win.dispatchEvent(new Event("pageshow"));
  key("Space");
  click("autopilot-button");
  expect(pending.size).toBe(0);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  flush(60000);
  expect(sim.snapshot()).toEqual(snapshot);
  flush(60020);
  expect(sim.state.elapsed).toBeGreaterThan(snapshot.state.elapsed);
  expect(scene.dispose).not.toHaveBeenCalled();
  host.dispose();
});

test("退出后重新挂载只响应一次按键和点击，旧实例、诊断对象与帧回调彻底释放", () => {
  const { win, mount, key, click, pending, hide } = page();
  const first = mount();
  expect(win).toHaveProperty("starLaunchDebug");
  hide(false);
  first.host.dispose();
  expect(first.scene.dispose).toHaveBeenCalledTimes(1);
  expect(pending.size).toBe(0);
  expect(win).not.toHaveProperty("starLaunchDebug");
  const second = mount();
  key("Space", { ctrlKey: true });
  key("Space", { isComposing: true });
  expect(second.sim.state.ignited).toBe(false);
  key("Space");
  key("Space", { repeat: true });
  click("map-button");
  expect(first.sim.state.ignited || first.scene.mapMode).toBe(false);
  expect(second.sim.state).toMatchObject({ ignited: true, currentStage: 0 });
  expect(second.scene.mapMode).toBe(true);
  second.host.dispose();
  expect(pending.size).toBe(0);
});

test("非本机地址正常挂载游戏且不发布飞行调试接口", () => {
  const { win, mount, key } = page("example.org");
  const { sim, host } = mount();
  key("Space");
  expect(sim.state.ignited).toBe(true);
  expect(win).not.toHaveProperty("starLaunchDebug");
  host.dispose();
});


test("撞地自动恢复时控制面板立即清空方向键，待机期间不再请求帧", () => {
  const { key, flush, mount, pending } = page();
  const { sim, scene, host } = mount();
  key("ArrowDown");
  sim.state = { ...sim.state, altitude: 1, position: { x: 0, y: 6371001 }, velocity: { x: 0, y: -500 } };
  flush(0);
  flush(20);
  expect(scene.resetFlightVisuals).toHaveBeenCalledTimes(1);
  expect(sim.state.elapsed).toBe(0);
  expect(shellUpdate).toHaveBeenLastCalledWith("flight", false, expect.objectContaining({ throttleDown: false }));
  expect(pending.size).toBe(0);
  host.dispose();
});


test("长帧分别保留上一帧工作量、回调空档和本次绘制时间，重测与暂停都切断计时", () => {
  let now = 100;
  vi.stubGlobal("performance", { now: () => now });
  const { mount, key, flush } = page();
  const { debug, scene, host } = mount();
  key("Space");
  flush(100);
  debug.measure(true);
  scene.update.mockImplementationOnce(() => { now += 24; });
  now = 116;
  flush(116);
  now = 174;
  scene.update.mockImplementationOnce(() => { now += 3; });
  flush(174);
  const time = debug.stats.realTime!;
  expect(time.work).toMatchObject({ max: 24, overBudget: 1 });
  expect(time.stalls).toMatchObject([{ gap: 58, priorWork: 24, between: 34, render: 3, phase: "ASCENT" }]);
  key("Escape");
  flush(200);
  key("Escape");
  now = 5000;
  flush(5000);
  now = 5060;
  flush(5060);
  expect(debug.stats.realTime!.stalls[1]?.between).toBeUndefined();
  debug.measure(true);
  for (let i=1; i<=50; i++) flush(now += i === 1 ? 300 : 40);
  expect(debug.stats.realTime!.longFrames).toBe(50);
  expect(debug.stats.realTime!.stalls.length).toBeLessThanOrEqual(16);
  expect(debug.stats.realTime!.stalls[0]?.gap).toBeCloseTo(300);
  expect(debug.stats.realTime!.stalls[0]?.priorWork).toBeUndefined();
  host.dispose();
});

test("实时验收只测有效飞行帧，长帧记录未截断的间隔，暂停与人工步进不混入统计", () => {
  const { mount, key, flush } = page();
  const { debug, scene, host, sim } = mount();
  key("Space");
  flush(100);
  flush(120);
  expect(scene.inspectFrame).not.toHaveBeenCalled();
  debug.measure(true);
  for (let n = 1; n <= 99; n++) flush(120 + n * 10);
  const before = sim.state.elapsed;
  flush(1260);
  expect(sim.state.elapsed - before).toBeCloseTo(0.3, 8);
  key("Escape");
  flush(1300);
  key("Escape");
  flush(90000);
  expect(debug.stats.frames).toBe(100);
  expect(debug.stats.maxPathError).toBe(0.003);
  const stats = debug.stats.realTime!;
  expect(stats.seconds).toBeCloseTo(1.14, 6);
  expect(stats.fps).toBeCloseTo(100 / 1.14, 4);
  expect(stats.p95).toBe(10);
  expect(stats.max).toBeCloseTo(150, 6);
  expect(stats.longFrames).toBe(1);
  debug.measure(false);
  flush(90020);
  expect(debug.stats.frames).toBe(100);
  debug.setManual(true);
  debug.step(5);
  expect(debug.stats.frames).toBe(5);
  expect(debug.stats.realTime).toBeUndefined();
  host.dispose();
});
