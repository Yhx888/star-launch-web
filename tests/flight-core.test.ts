import { expect, test } from "vitest";
import { EARTH, MOON, moonPosition, moonVelocity, distanceToMoonSurface } from "../src/simulation/physics";
import config from "../src/data/rocket.json";
import { FlightPredictions } from "../src/game/prediction";
import { createInitialFlightState, forecastFlight, massForStage, stepFlight } from "../src/simulation/flight";
import { predictTransfer } from "../src/simulation/transfer";
import { circularOrbitSpeed, mapOrbit, orbitalElements } from "../src/simulation/orbit";
import { returning, escaping, lunarImpact, lunarDeparture } from "./flight-cases";

// 独立四阶积分按牛顿引力直接项、间接项与指数大气算到地表，0.25 和 0.0625 秒步长交叉核对。
test.each([
  [0, 10988.045936, 721936.625, -6329964.337],
  [1, 10989.015422, 722060.386, -6329950.221],
  [2, 10990.032967, 722194.780, -6329934.889]
] as const)("离月关机返地使用当前级阻力，级段索引 %i", (currentStage, elapsed, x, y) => {
  const state = { ...createInitialFlightState(config), ...lunarDeparture, altitude: 15_683_100,
    currentStage, mass: massForStage(config, currentStage) };
  const path = new FlightPredictions(config).read(state, false).primary!;
  const end = path.samples.at(-1)!;
  expect(path.end).toBe("earth-impact");
  expect(Math.hypot(end.position.x - x, end.position.y - y)).toBeLessThan(1);
  expect(Math.abs(end.elapsed - elapsed)).toBeLessThan(0.005);
  expect(forecastFlight(state, config, 36_000, 1).samples.at(-1)).toEqual(end);
});

test("离月到触地，真空滑行和再入途中重算都与 120 Hz 实飞一致", { timeout: 20_000 }, () => {
  let state = { ...createInitialFlightState(config), ...lunarDeparture, altitude: 15_683_100,
    currentStage: 2, mass: massForStage(config, 2) };
  const forecasts = new FlightPredictions(config);
  const end = () => forecasts.read(state, false).primary!.samples.at(-1)!;
  const impacts = [end()];
  for (let i = 0; i < 1_200_000 && !state.crashed; i++) {
    const previous = state.altitude;
    state = stepFlight(state, config, 1 / 120);
    if (i === 1_079_999) {
      expect(Math.hypot(state.position.x - 6_522_375.754, state.position.y + 6_373_399.871)).toBeLessThan(1);
    }
    if (previous > 10_000 && state.altitude <= 10_000) impacts.push(end());
  }
  expect(state.impact).toBe("earth");
  expect(impacts).toHaveLength(2);
  for (const contact of impacts) {
    expect.soft(Math.hypot(contact.position.x - state.position.x, contact.position.y - state.position.y)).toBeLessThan(1);
    expect.soft(Math.abs(contact.elapsed - state.elapsed)).toBeLessThan(0.005);
    expect.soft(Math.hypot(contact.velocity.x - state.velocity.x, contact.velocity.y - state.velocity.y)).toBeLessThan(0.1);
  }
});

test("两张地图基准分别对应长周期回落和地心逃逸，均不能误报撞月", () => {
  const fall = predictTransfer(returning, 36_000, 60_000_000);
  const escape = predictTransfer(escaping, 36_000, 60_000_000);
  const radius = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);
  expect(radius(fall.points.at(-1)!)).toBeCloseTo(EARTH.radius, 2);
  expect(radius(escape.points.at(-1)!)).toBeCloseTo(60_000_000, 2);
  expect(escaping.orbit.apoapsis).toBe(Infinity);
  for (const initial of [returning, escaping]) {
    const window = predictTransfer(initial, 36_000, 60_000_000);
    const t = window.encounterTime!;
    const approach = predictTransfer(initial, t - initial.elapsed, 60_000_000);
    expect(distanceToMoonSurface(approach.points.at(-1)!, t)).toBeGreaterThan(3_500_000);
  }
  const impact = predictTransfer(lunarImpact, 36_000, 60_000_000);
  expect(distanceToMoonSurface(impact.points.at(-1)!, impact.encounterTime!)).toBeCloseTo(0, 1);
});

test("实飞把撞击状态精确定位在地表，预测和实飞共用运动月面判定", () => {
  const s = createInitialFlightState(config);
  const crash = stepFlight({ ...s, position: { x: 0, y: EARTH.radius + 1 }, velocity: { x: 0, y: -500 },
    altitude: 1 }, config, 1 / 120);
  expect(crash.crashed).toBe(true);
  expect(crash.elapsed).toBeCloseTo(0.002, 5);
  expect(crash.altitude).toBeCloseTo(0, 4);
  const moon = moonPosition(0), v = moonVelocity(0);
  const position = { x: moon.x - 12_000, y: moon.y + MOON.radius - 6 };
  const velocity = { x: v.x + 90_000, y: v.y };
  const start = { ...s, position, velocity, altitude: Math.hypot(position.x, position.y) - EARTH.radius };
  // 两端均在月面以上，中途掠入月面，单查步进终点会穿透。
  const graze = stepFlight(start, config, 0.25);
  expect(graze.crashed).toBe(true);
  expect(graze.elapsed).toBeLessThan(0.13);
  expect(distanceToMoonSurface(graze.position, graze.elapsed)).toBeCloseTo(0, 3);
  const prediction = predictTransfer(start, 0.25, 60_000_000);
  expect(prediction.encounterTime).toBeCloseTo(graze.elapsed, 5);
});

test("长周期回落持续到地表，逃逸显示范围与预测时间、步数耗尽互相区分", () => {
  const fall = mapOrbit(returning);
  expect(Math.hypot(fall.points.at(-1)!.x, fall.points.at(-1)!.y)).toBeCloseTo(EARTH.radius, 2);
  expect(fall.end).toBe("earth-impact");
  expect(mapOrbit(escaping).end).toBe("range");
  expect(predictTransfer(escaping, 300, 60_000_000).end).toBe("time");
  expect(predictTransfer(escaping, 300, 60_000_000, 2).end).toBe("budget");
  expect(predictTransfer(escaping, 300, 60_000_000).approach).toBeUndefined();
  for (const s of [returning, escaping]) {
    const forecast = mapOrbit(s);
    expect(forecast.approach?.kind).toBe("flyby");
    expect(forecast.approach!.altitude).toBeGreaterThan(3_500_000);
    const { position, velocity, elapsed } = forecast.approach!.sample;
    const p = moonPosition(elapsed), v = moonVelocity(elapsed);
    expect(Math.abs((position.x - p.x) * (velocity.x - v.x) + (position.y - p.y) * (velocity.y - v.y))).toBeLessThan(1);
  }
  const contact = mapOrbit(lunarImpact);
  expect(contact.end).toBe("moon-impact");
  expect(contact.approach?.kind).toBe("impact");
  expect(contact.approach?.sample.elapsed).toBe(contact.samples.at(-1)?.elapsed);
});

test("滑行、带推力和圆轨道的每个采样点带真实时间与速度，物理预报不随显示参考系移动", () => {
  const radius = EARTH.radius + 150_000;
  const position = { x: 0, y: radius }, velocity = { x: circularOrbitSpeed(radius), y: 0 };
  const circular = { ...createInitialFlightState(config), position, velocity, elapsed: 7, altitude: 150_000,
    orbit: orbitalElements({ position, velocity }) };
  const closed = mapOrbit(circular);
  expect(closed.end).toBe("closed");
  expect(closed.samples.at(-1)!.elapsed - 7).toBeCloseTo(2 * Math.PI * radius / velocity.x, 4);
  const moon = moonPosition(0), v = moonVelocity(0);
  const p = { x: moon.x, y: moon.y + MOON.radius + 4000 }, u = { x: v.x, y: v.y - 500 };
  const descending = mapOrbit({ position: p, velocity: u, orbit: orbitalElements({ position: p, velocity: u }), elapsed: 0 });
  const touch = descending.samples.at(-1)!;
  expect(touch.elapsed).toBeGreaterThan(7);
  expect(distanceToMoonSurface(touch.position, touch.elapsed)).toBeCloseTo(0, 2);
  const powered = forecastFlight({ ...circular, ignited: true, throttle: 1 }, config, 300, 0.25);
  for (const path of [closed, powered, descending, mapOrbit(returning)]) {
    expect(path.samples.length).toBe(path.points.length);
    expect(path.samples.every((s, i) => s.position === path.points[i] && Number.isFinite(s.velocity.x + s.velocity.y)
      && (i === 0 || s.elapsed > path.samples[i - 1]!.elapsed))).toBe(true);
  }
});

test("转移段与逐步实飞在同一时刻的状态相符，关机滑行不改初值", () => {
  const state = { ...createInitialFlightState(config), ...returning,
    altitude: Math.hypot(returning.position.x, returning.position.y) - EARTH.radius };
  const copy = structuredClone(state);
  const forecast = predictTransfer(state, 600, 60_000_000).samples.at(-1)!;
  let actual = state;
  for (let i = 0; i < 72_000; i++) actual = stepFlight(actual, config, 1 / 120);
  expect(state).toEqual(copy);
  expect(forecast.elapsed).toBeCloseTo(actual.elapsed, 5);
  expect(Math.hypot(forecast.position.x - actual.position.x, forecast.position.y - actual.position.y)).toBeLessThan(1);
  expect(Math.hypot(forecast.velocity.x - actual.velocity.x, forecast.velocity.y - actual.velocity.y)).toBeLessThan(0.01);
});

test("接近圆化但近地点仍在地表以下的轨道，两端都到地表", () => {
  const position = { x: 0, y: EARTH.radius + 160_000 };
  const velocity = { x: circularOrbitSpeed(position.y) * 0.98, y: 65 };
  const orbit = orbitalElements({ position, velocity });
  expect(orbit.periapsis).toBeLessThan(0);
  const path = mapOrbit({ position, velocity, orbit, elapsed: 30 });
  for (const p of [path.behind.at(-1)!, path.points.at(-1)!]) {
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(EARTH.radius, 2);
  }
});

test("预报拒绝无效时间和采样间隔，异常数据不会生成可见轨迹", () => {
  const start = { ...createInitialFlightState(config), ...returning, ignited: true, throttle: 1 };
  expect(forecastFlight(start, config, 60, -1).end).toBe("invalid");
  expect(predictTransfer(returning, NaN, 60_000_000).end).toBe("invalid");
  const bad = mapOrbit({ ...returning, velocity: { x: Infinity, y: 0 } });
  expect(bad.end).toBe("invalid");
  expect(bad.points).toHaveLength(0);
});
