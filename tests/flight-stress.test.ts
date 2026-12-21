import { expect, test } from "vitest";
import config from "../src/data/rocket.json";
import { FlightSession, replayFlight } from "../src/game/session";
import { FixedStepSimulator } from "../src/game/simulator";
import { massForStage } from "../src/simulation/flight";
import { EARTH, MOON, distanceToMoonSurface } from "../src/simulation/physics";
import { mapOrbit, orbitalElements } from "../src/simulation/orbit";

function generator(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

test.each(["patched", "perturbed"] as const)("%s 固定种子检查两千组低空、近圆、临界逃逸与地月转移的端点和时间顺序", { timeout: 30_000 }, gravityModel => {
  const random = generator(230511);
  const counts = new Map<string, number>();
  let checked = 0;
  const durations: number[] = [];
  for (let i = 0; i < 2000; i++) {
    const radius = EARTH.radius + (i % 2 ? random() * 250_000 : random() * 24_000_000) + 0.5;
    const angle = random() * 2 * Math.PI;
    const position = { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
    const elapsed = random() * 25_000;
    if (distanceToMoonSurface(position, elapsed) <= 0) continue;
    const v = Math.sqrt(EARTH.mu / radius);
    const mode = i % 5;
    const speed = mode === 0 ? v * (1 + (random() - 0.5) * 1e-8)
      : mode === 1 ? v * Math.SQRT2 + random() - 0.5 : random() * 37_000;
    const heading = mode === 0 ? angle - Math.PI / 2 : random() * Math.PI * 2;
    const velocity = { x: speed * Math.cos(heading), y: speed * Math.sin(heading) };
    const orbit = orbitalElements({ position, velocity });
    const before = performance.now();
    const stage = i % config.stages.length;
    const vehicle = gravityModel === "patched" ? { stage: config.stages[stage]!, mass: massForStage(config, stage) } : undefined;
    const path = mapOrbit({ position, velocity, orbit, elapsed, gravityModel }, vehicle);
    durations.push(performance.now() - before);
    const last = path.samples.at(-1)!;
    counts.set(path.end, (counts.get(path.end) ?? 0) + 1);
    const tag = "样本 " + i + " " + path.end;
    expect(path.end, tag).not.toBe("invalid");
    expect(path.samples.length, tag).toBeGreaterThan(1);
    let prev = -Infinity;
    for (const s of path.samples) {
      const p = s.position;
      if (!(s.gravityModel === gravityModel && s.elapsed > prev && Number.isFinite(p.x + p.y + s.velocity.x + s.velocity.y) &&
          Math.hypot(p.x, p.y) >= EARTH.radius - 0.01 && distanceToMoonSurface(p, s.elapsed) >= -0.01)) {
        throw new Error(tag + " 时间倒退、数值发散或飞入天体 " + JSON.stringify(s));
      }
      prev = s.elapsed;
      checked++;
    }
    if (path.end === "earth-impact") expect(Math.hypot(last.position.x, last.position.y), tag).toBeCloseTo(EARTH.radius, 2);
    if (path.end === "moon-impact") expect(distanceToMoonSurface(last.position, last.elapsed), tag).toBeCloseTo(0, 2);
    if (path.end === "closed") expect(last.position, tag).toEqual(position);
    if (path.end === "range") expect(Math.hypot(last.position.x, last.position.y), tag).toBeCloseTo(3 * MOON.orbitRadius, 2);
  }
  durations.sort((a, b) => a - b);
  console.log("预报样本", Object.fromEntries(counts), "检查点数", checked,
    "单次预报 P95 毫秒", durations[Math.floor(0.95 * durations.length)]);
  expect(counts.size).toBeGreaterThanOrEqual(5);
});

test.each(["patched", "perturbed"] as const)("%s 一千组随机操作在可变帧率和恢复后仍可逐段复现", { timeout: 30_000 }, gravityModel => {
  const random = generator(3112);
  const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "KeyA", "KeyR", "KeyT", "Escape"];
  for (let i = 0; i < 1000; i++) {
    const session = new FlightSession(new FixedStepSimulator(config, gravityModel));
    session.input(i % 2 ? "Space" : "Orbit");
    session.record();
    for (let k = 0; k < 12; k++) {
      const code = keys[Math.floor(random() * keys.length)]!;
      session.input(code);
      const delta = 1 / [30, 60, 90, 144][Math.floor(random() * 4)]!;
      for (let n = 0; n < 5; n++) session.advance(delta);
      session.input(code, false);
    }
    const replay = replayFlight(config, JSON.parse(JSON.stringify(session.stop())));
    expect(replay.snapshot(), "随机序列 " + i).toEqual(session.sim.snapshot());
    expect(Number.isFinite(replay.state.altitude + replay.state.elapsed)).toBe(true);
  }
});
