import { EARTH, MOON, MOON_SOI_RADIUS, dragAcceleration, moonPosition } from "./physics";
import type { Motion as Sample, RocketStageConfig, Vector2 } from "./types";
import { boundary, coastGravity, primaryBody, relativeMotion, sphereCrossing, traceStep, type Body } from "./world";
import { add, magnitude } from "./vector";

export type PathEnd = "closed" | "lunar-closed" | "earth-impact" | "moon-impact" | "range" | "time" | "budget" | "invalid" | "inactive";
export type Airframe = { mass: number; stage: RocketStageConfig };

export interface LunarApproach {
  kind: "flyby" | "impact";
  sample: Sample;
  altitude: number;
}

export interface Trajectory {
  samples: Sample[];
  points: Vector2[];
  end: PathEnd;
  approach?: LunarApproach;
  encounterTime?: number;
}

export function trajectory(samples: Sample[], end: PathEnd, approach?: LunarApproach): Trajectory {
  return { samples, points: samples.map(s => s.position), end, approach, encounterTime: approach?.sample.elapsed };
}

function move(p: Vector2, v: Vector2, dt: number): Vector2 {
  return { x: p.x + v.x * dt, y: p.y + v.y * dt };
}

// 四阶积分的中间速度也参与阻力计算。交界步由调用方拆分，步内不能混用两个主天体。
function step(s: Sample, h: number, body?: Body, vehicle?: Airframe): Sample {
  const { position: p, velocity: v, elapsed: t } = s;
  const acceleration = (point: Vector2, speed: Vector2, time: number) => {
    const gravity = coastGravity(point, time, body);
    if (!vehicle) return gravity;
    const { mass, stage } = vehicle;
    return add(gravity, dragAcceleration(speed, Math.max(0, magnitude(point) - EARTH.radius),
      mass, stage.dragCoefficient, stage.referenceArea));
  };
  const a = acceleration(p, v, t);
  const v2 = move(v, a, h / 2);
  const b = acceleration(move(p, v, h / 2), v2, t + h / 2);
  const v3 = move(v, b, h / 2);
  const c = acceleration(move(p, v2, h / 2), v3, t + h / 2);
  const d = acceleration(move(p, v3, h), move(v, c, h), t + h);
  return {
    position: {
      x: p.x + h * (v.x + h * (a.x + b.x + c.x) / 6),
      y: p.y + h * (v.y + h * (a.y + b.y + c.y) / 6)
    },
    velocity: {
      x: v.x + h * (a.x + 2 * b.x + 2 * c.x + d.x) / 6,
      y: v.y + h * (a.y + 2 * b.y + 2 * c.y + d.y) / 6
    },
    elapsed: t + h, gravityModel: s.gravityModel
  };
}

function lunarDistance(s: Sample, moon = moonPosition(s.elapsed)): number {
  return Math.hypot(s.position.x - moon.x, s.position.y - moon.y);
}

export function predictTransfer(
  start: Sample, horizon: number, limit: number, maxSteps = 2400, vehicle?: Airframe
): Trajectory {
  if (!Number.isFinite(horizon) || horizon <= 0 || !(limit > 0)
      || !Number.isFinite(start.position.x + start.position.y + start.velocity.x + start.velocity.y + start.elapsed)) {
    return trajectory([], "invalid");
  }
  let current = start;
  const samples = [start];
  const end = start.elapsed + horizon;
  let approach: LunarApproach | undefined;
  for (let i = 0; i < maxSteps && current.elapsed < end; i++) {
    const speed = magnitude(current.velocity);
    const radius = magnitude(current.position);
    const altitude = radius - EARTH.radius;
    const body = start.gravityModel === "patched" ? primaryBody(current) : undefined;
    let dt = Math.min(end - current.elapsed, 24, 0.014 * radius / Math.max(speed, 1),
      0.024 * lunarDistance(current) / (speed + Math.abs(MOON.angularSpeed) * MOON.orbitRadius));
    const air = altitude < EARTH.atmosphereHeight + (speed + 150) * dt ? vehicle : undefined;
    // 低空限制一步穿过的大气厚度，避免一次越过大部分稠密大气。
    if (air) dt = Math.min(dt, Math.max(800, altitude / 6) / Math.max(speed, 1), 0.5 + altitude / 25_000);
    const at = (offset: number) => step(current, offset, body, air);
    const full = at(dt);
    const edge = body && sphereCrossing(current, full, at, body);
    const result = traceStep(current, edge ?? full, at, true);
    const beyond = magnitude(result.sample.position) >= limit;
    const next = beyond ? boundary(dt, at, p => magnitude(p.position) >= limit) : result.sample;
    if (!Number.isFinite(next.position.x + next.position.y + next.velocity.x + next.velocity.y + next.elapsed)
        || next.elapsed <= current.elapsed) return trajectory(samples, "invalid", approach);

    // 只有相对径向速度从负到正才能证明一次飞掠。到达预报边界不能推断已经最近。
    if (result.closest && result.closest.elapsed < next.elapsed) {
      const altitude = relativeMotion(result.closest, "moon").gap;
      if (altitude < MOON_SOI_RADIUS - MOON.radius && altitude < (approach?.altitude ?? Infinity)) {
        approach = { kind: "flyby", sample: result.closest, altitude };
        if (result.closest.elapsed > current.elapsed) samples.push(result.closest);
      }
    }
    samples.push(next);
    if (result.impact === "moon") return trajectory(samples, "moon-impact", { kind: "impact", sample: next, altitude: 0 });
    if (result.impact === "earth") return trajectory(samples, "earth-impact", approach);
    if (beyond) return trajectory(samples, "range", approach);
    current = next;
  }
  return trajectory(samples, current.elapsed >= end ? "time" : "budget", approach);
}
