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
  const canvas = new EventTarget();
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
  function mount() {
    const game = new FlightGame(config, false);
    const scene = {
      mapMode: false, burnPreview: false, update: vi.fn(), resize: vi.fn(), dispose: vi.fn(), resetFlightVisuals: vi.fn(),
      toggleMapMode() { this.mapMode = !this.mapMode; }
    };
    const host = mountBrowser(canvas as HTMLCanvasElement, game, scene as unknown as FlightScene, vi.fn());
    click("enter-button");
    click("close-help-button");
    return { sim: game.session.sim, scene, host };
  }
  return { win, doc, canvas, pending, key, click, hide, flush, mount };
}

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
