import { expect, test } from "vitest";
import config from "../src/data/rocket.json";
import { FlightGame } from "../src/game/application";
import { replayFlight } from "../src/game/session";
import { stepFlight } from "../src/simulation/flight";
import { orbitalElements } from "../src/simulation/orbit";
import { EARTH, MOON, MOON_SOI_RADIUS, moonPosition, moonVelocity } from "../src/simulation/physics";
import { relativeMotion } from "../src/simulation/world";
import { trajectoryFrame } from "../src/render/trajectory";
import { lunarDeparture, lunarImpact } from "./flight-cases";

function inOrbit() {
  const game = new FlightGame(config, true);
  game.command("Orbit");
  return game;
}

test("正式游戏在地心真空圆轨道上不受月球摄动，重发和回放保留模型", () => {
  const game = inOrbit();
  const { sim } = game.session;
  const r = EARTH.radius + 500_000;
  const position = { x: 0, y: r }, velocity = { x: Math.sqrt(EARTH.mu / r), y: 0 };
  sim.state = { ...sim.state, position, velocity, altitude: 500_000, orbit: orbitalElements({ position, velocity }) };
  game.session.record();
  for (let i = 0; i < 1000; i++) game.advance(0.1);
  expect(Math.abs(sim.state.altitude - 500_000)).toBeLessThan(0.01);
  const tape = JSON.parse(JSON.stringify(game.session.stop()));
  expect(replayFlight(config, tape).snapshot()).toEqual(sim.snapshot());
  tape.initial.state.gravityModel = "unknown";
  expect(() => replayFlight(config, tape)).toThrow(/快照/);
  sim.restart();
  expect(sim.state.gravityModel).toBe("patched");
});

test("奔月点火第 9294 帧远地点刚进入月球轨道带，未实际交会仍显示完整瞬时椭圆", () => {
  const game = inOrbit();
  const { sim } = game.session;
  const position = { x: 1861671.7522606682, y: 6242380.04517448 };
  const velocity = { x: 8764.684670062848, y: -2593.8092315610074 };
  sim.state = { ...sim.state, position, velocity, elapsed: 5606.63333329382,
    altitude: Math.hypot(position.x, position.y) - EARTH.radius, orbit: orbitalElements({ position, velocity }) };
  const path = game.frame().primary!;
  expect(path.samples.every(s => relativeMotion(s, "moon").gap > MOON_SOI_RADIUS - MOON.radius)).toBe(true);
  expect(path.end).toBe("closed");
  expect(path.points.at(-1)).toEqual(position);
  expect(path.behind).toHaveLength(0);
});

test.each([17_000_000, 25_900_000])("半径 %i 米的地心圆轨道穿过轨道带但未交会，超过十小时仍只闭合一圈", r => {
  const game = inOrbit();
  const { sim } = game.session;
  const position = { x: -r, y: 0 }, velocity = { x: 0, y: Math.sqrt(EARTH.mu / r) };
  sim.state = { ...sim.state, position, velocity, altitude: -position.x - EARTH.radius,
    orbit: orbitalElements({ position, velocity }) };
  const path = game.frame().primary!;
  expect(path.end).toBe("closed");
  expect(path.points.at(-1)).toEqual(position);
  expect(path.behind).toHaveLength(0);
});

test("压力样本 247 高弹道超过十小时仍在显示范围内，继续预报至触地", () => {
  const game = inOrbit();
  const { sim } = game.session;
  const position = { x: 5695210.957621642, y: 3284746.285010066 };
  const velocity = { x: -2373.5746544821754, y: 10163.473935661148 };
  sim.state = { ...sim.state, position, velocity, elapsed: 13000.931887654588,
    altitude: Math.hypot(position.x, position.y) - EARTH.radius, orbit: orbitalElements({ position, velocity }) };
  const path = game.frame().primary!;
  expect(path.end).toBe("earth-impact");
  expect(path.samples.at(-1)!.elapsed - sim.state.elapsed).toBeGreaterThan(36_000);
  expect(relativeMotion(path.samples.at(-1)!, "earth").gap).toBeCloseTo(0, 2);
});

test.each([2_000_000, 5_500_000, 5_989_000])("月心真空圆轨道以移动月球为焦点，半径 %i 米预报完整一圈", r => {
  const game = inOrbit();
  const { sim } = game.session;
  const m = moonPosition(0), v = moonVelocity(0);
  const speed = Math.sqrt(MOON.mu / r);
  const position = { x: m.x + r, y: m.y }, velocity = { x: v.x, y: v.y + speed };
  sim.state = { ...sim.state, position, velocity, altitude: Math.hypot(position.x, position.y) - EARTH.radius,
    orbit: orbitalElements({ position, velocity }) };
  const path = game.frame().primary!;
  expect(path.end).toBe("lunar-closed");
  expect(path.samples.every(s => s.gravityModel === "patched")).toBe(true);
  expect(path.samples.at(-1)!.elapsed).toBeCloseTo(2 * Math.PI * r / speed, 4);
  const line = trajectoryFrame(sim.state, path).forward;
  expect(Math.max(...line.map(p => Math.abs(Math.hypot(p.x - m.x, p.y - m.y) - r)))).toBeLessThan(1);
  expect(Math.hypot(line.at(-1)!.x - position.x, line.at(-1)!.y - position.y)).toBeLessThan(1);
  for (let i = 0; i < 120_000; i++) sim.state = stepFlight(sim.state, config, 1 / 120);
  expect(relativeMotion(sim.state, "moon").gap).toBeCloseTo(r - MOON.radius, 2);
});

test.each([lunarDeparture, lunarImpact])("进出移动影响球都保留边界样本，对齐实飞且分段保持二体能量 $elapsed", { timeout: 20_000 }, start => {
  const game = inOrbit();
  const { sim } = game.session;
  sim.state = { ...sim.state, ...start, altitude: Math.hypot(start.position.x, start.position.y) - EARTH.radius };
  const path = game.frame().primary!;
  const radius = (s: typeof start.position) => Math.hypot(s.x, s.y);
  const split = path.samples.find(s => Math.abs(relativeMotion(s, "moon").gap + MOON.radius - MOON_SOI_RADIUS) < 0.001);
  expect(split).toBeDefined();
  expect(split!.gravityModel).toBe("patched");
  const lunar = start === lunarDeparture;
  const duration = split!.elapsed - start.elapsed;
  for (let i = 0; i < Math.floor(duration * 120); i++) sim.state = stepFlight(sim.state, config, 1 / 120);
  sim.state = stepFlight(sim.state, config, split!.elapsed - sim.state.elapsed);
  expect(Math.hypot(sim.state.position.x - split!.position.x, sim.state.position.y - split!.position.y)).toBeLessThan(2);
  expect(Math.hypot(sim.state.velocity.x - split!.velocity.x, sim.state.velocity.y - split!.velocity.y)).toBeLessThan(0.01);
  const end = path.samples.at(-1)!;
  expect(path.end).toBe(lunar ? "earth-impact" : "moon-impact");
  for (let i = 0; i < 1_200_000 && !sim.state.crashed && !sim.state.landed; i++) {
    sim.state = stepFlight(sim.state, config, 1 / 120);
  }
  expect(sim.state.impact).toBe(lunar ? "earth" : "moon");
  expect(Math.abs(sim.state.elapsed - end.elapsed)).toBeLessThan(0.005);
  expect(Math.hypot(sim.state.position.x - end.position.x, sim.state.position.y - end.position.y)).toBeLessThan(1);
  for (const before of [true, false]) {
    const body = before === lunar ? "moon" : "earth";
    const primary = body === "moon" ? MOON : EARTH;
    const energies = path.samples.filter(s => (s.elapsed <= split!.elapsed) === before
      && radius(s.position) > EARTH.radius + 180_000).map(s => {
      const rel = relativeMotion(s, body);
      return rel.speed ** 2 / 2 - primary.mu / (primary.radius + rel.gap);
    });
    expect(energies.length).toBeGreaterThan(10);
    expect(Math.max(...energies) - Math.min(...energies)).toBeLessThan(1);
  }
});
