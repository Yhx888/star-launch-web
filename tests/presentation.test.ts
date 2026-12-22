import { beforeEach, describe, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import { formatAcceleration, formatAltitude, formatApsis, formatSignedSpeed, formatSpeed, formatThrottle, phaseName } from "../src/ui/format";
import { loadProgress, saveBestOrbit } from "../src/platform/storage";
import { flightGuidance } from "../src/ui/guidance";
import { createInitialFlightState } from "../src/simulation/flight";
import { MOON, moonPosition, moonVelocity } from "../src/simulation/physics";
import rocketConfig from "../src/data/rocket.json";
import { lunarDeparture } from "./flight-cases";

describe("界面数据", () => {
  test("微推力与真正的零油门明确区分", () => {
    expect([0, .002, .0099, .01, .85, 1].map(v => formatThrottle(v))).toEqual(["0%", "<1%", "<1%", "1%", "85%", "100%"]);
  });
  test("近地点在地表以下和逃逸时的远地点明确标注", () => {
    expect(formatApsis(-23_000)).toBe("地表以下");
    expect(formatApsis(Infinity)).toBe("逃逸");
    expect(formatApsis(120_000)).toBe("120.0 km");
  });
  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value)
    });
  });

  test("手动达到逃逸能量后优先提示收油和恢复，不再要求顺行加速", () => {
    const base = createInitialFlightState(rocketConfig);
    const state = { ...base, altitude: 13_628_200, currentStage: 2, ignited: true, throttle: 1,
      orbit: { ...base.orbit, apoapsis: Infinity, eccentricity: 2 } };
    const guide = flightGuidance(state, "INSERTION", false);
    expect(phaseName("INSERTION", state.orbit.apoapsis)).toBe("地心逃逸");
    expect(guide.title).toContain("逃逸");
    expect(guide.detail).toContain("↓");
    expect(guide.detail).toContain("R");
  });

  test("高度和速度使用适合飞行阅读的单位", () => {
    expect(formatAltitude(850)).toBe("850 m");
    expect(formatAltitude(125_400)).toBe("125.4 km");
    expect(formatSpeed(7_812)).toBe("7.81 km/s");
  });

  test("垂直速度和加速度保留方向及变化量", () => {
    expect(formatSignedSpeed(18.25)).toBe("+18 m/s");
    expect(formatSignedSpeed(-4.6)).toBe("-5 m/s");
    expect(formatSignedSpeed(1_250)).toBe("+1.25 km/s");
    expect(formatSignedSpeed(-1_250)).toBe("-1.25 km/s");
    expect(formatAcceleration(6.083)).toBe("6.1 m/s²");
  });

  test("飞行阶段使用简洁中文名称", () => {
    expect(phaseName("READY")).toBe("发射准备");
    expect(phaseName("INSERTION")).toBe("轨道注入");
    expect(phaseName("FREE_FLIGHT")).toBe("自由飞行");
  });

  test("只保存更高的最佳轨道且解锁自由飞行", () => {
    saveBestOrbit(140_000);
    saveBestOrbit(120_000);

    expect(loadProgress()).toEqual({ bestOrbit: 140_000, freeFlightUnlocked: true });
  });

  test("旧存档缺解锁标记时，新入轨也能解锁并保留原有更高纪录", () => {
    const key = "star-launch-progress-v1";
    localStorage.setItem(key, JSON.stringify({ bestOrbit: 200_000, muted: true }));
    saveBestOrbit(150_000);
    expect(loadProgress()).toEqual({ bestOrbit: 200_000, freeFlightUnlocked: true });
  });

  test("损坏的高度回退到零，短暂读失败不会用默认值覆盖存档", () => {
    const key = "star-launch-progress-v1";
    for (const stored of ['{"bestOrbit":-10}', '{"bestOrbit":1e999}', "null", "[", ""]) {
      localStorage.setItem(key, stored);
      expect(loadProgress()).toEqual({ bestOrbit: 0, freeFlightUnlocked: false });
    }
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("读取失败"); }, setItem });
    expect(loadProgress().freeFlightUnlocked).toBe(false);
    saveBestOrbit(160_000);
    expect(setItem).not.toHaveBeenCalled();
  });

  test("存档写入不可用时不阻断飞行流程", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => { throw new Error("存储不可用"); }
    });

    expect(() => saveBestOrbit(140_000)).not.toThrow();
  });

  test("发射准备阶段明确说明点火键和自动满推力", () => {
    const guidance = flightGuidance(createInitialFlightState(rocketConfig), "READY", false);

    expect(guidance.title).toBe("点火升空");
    expect(guidance.detail).toContain("Space");
    expect(guidance.detail).toContain("满推力");
  });

  test("达到分级高度后明确提示玩家执行分离", () => {
    const state = { ...createInitialFlightState(rocketConfig), altitude: 36_000, ignited: true };

    const guidance = flightGuidance(state, "MAX_Q", false);

    expect(guidance.title).toBe("执行一级分离");
    expect(guidance.detail).toContain("Space");
  });

  test("自由飞行不再显示上升阶段指引", () => {
    const guidance = flightGuidance(createInitialFlightState(rocketConfig), "FREE_FLIGHT", false);

    expect(guidance.title).toBe("自由飞行");
    expect(guidance.detail).toContain("T");
  });

  test("分离后优先提示再次点火，区分二级和三级", () => {
    const base = createInitialFlightState(rocketConfig);
    const second = flightGuidance({ ...base, currentStage: 1, altitude: 35_100 }, "STAGE_1", false);
    const third = flightGuidance({ ...base, currentStage: 2, altitude: 105_100 }, "INSERTION", false);
    expect(second.title).toContain("点燃二级");
    expect(third.title).toContain("点燃三级");
    expect(third.detail).toContain("Space");
  });

  test("离月返地、环月和再入分别按轨迹结果指引，不误报进近或逃逸", () => {
    const base = createInitialFlightState(rocketConfig);
    const leaving = { ...base, ...lunarDeparture, altitude: 15_683_100 };
    const manual = (state: typeof base, end: "earth-impact" | "lunar-closed") =>
      flightGuidance(state, "FREE_FLIGHT", false, undefined, undefined, end);
    expect(manual(leaving, "earth-impact").title).toContain("离月");
    expect(manual(leaving, "earth-impact").detail).toContain("地表");
    const lunar = { ...leaving, orbit: { ...leaving.orbit, apoapsis: Infinity } };
    expect(manual(lunar, "lunar-closed").title).toContain("环绕月球");
    expect(manual(base, "earth-impact").detail).toContain("地表");
  });

  test("等待对准时只提示切换到另一种视角", () => {
    const state = createInitialFlightState(rocketConfig);
    const guide = (map: boolean) => flightGuidance(state, "FREE_FLIGHT", true, "WAIT", 12.4, undefined, map);
    expect(guide(false).detail).toContain("查看全局航线");
    expect(guide(true).detail).toContain("13 秒");
    expect(guide(true).detail).toContain("返回火箭视角");
    expect(guide(true).detail).not.toContain("查看全局航线");
  });

  test("自动驾驶告诉玩家下一次分离的高度，近月时显示相对月面的距离与速度", () => {
    const base = createInitialFlightState(rocketConfig);
    expect(flightGuidance(base, "ASCENT", true, "ASCENT").detail).toContain("35 km");
    expect(flightGuidance({ ...base, currentStage: 1 }, "STAGE_1", true, "ASCENT").detail).toContain("105 km");
    const moon = moonPosition(0);
    const v = moonVelocity(0);
    const state = { ...base, position: { x: moon.x + MOON.radius + 80, y: moon.y }, velocity: { x: v.x - 4, y: v.y } };
    for (const auto of [true, false]) {
      const guide = flightGuidance(state, "FREE_FLIGHT", auto, "DESCENT");
      expect(guide.detail).toContain("80 m");
      expect(guide.detail).toContain("4 m/s");
    }
  });
});

test("地图可通过 M 切换，推力预估由玩家单独开启", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  expect(html).toMatch(/id="map-button"[^>]+aria-keyshortcuts="M"/);
  expect(html).toMatch(/<button id="burn-legend"[^>]+aria-pressed="false"/);
});

test("手册说明当前弹道与推力预估，火箭视角也能操作图例", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
  expect(html.slice(html.indexOf('id="help-menu"'))).toContain("推力预估");
  expect(app).not.toMatch(/"map-legend"\)\.hidden\s*=.*scene\.mapMode/);
});

test("页面声明图标以避免浏览器请求缺失的 favicon.ico", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

  expect(html).toMatch(/<link[^>]+rel=["']icon["'][^>]+href=["']data:image\/svg\+xml/);
});

test("首次进入时发射入口可访问，未解锁的返回轨道按钮保持隐藏", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  expect(html.match(/<section id="launch-gate"[^>]*>/)?.[0]).not.toContain('aria-hidden="true"');
  expect(html).toMatch(/id="orbit-button"[^>]+hidden/);
  expect(css).toMatch(/\[hidden\]\s*\{\s*display:\s*none\s*!important/);
});
