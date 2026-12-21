import { MOON, MOON_SOI_RADIUS, moonPosition, totalGravityAcceleration } from "./physics";
import type { Motion as Sample, Vector2 } from "./types";
import { boundary, relativeMotion, traceStep } from "./world";
import { magnitude } from "./vector";

export type PathEnd = "closed" | "earth-impact" | "moon-impact" | "range" | "time" | "budget" | "invalid" | "inactive";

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

// 远距预报用四阶积分扩大采样间隔，每个子步与实飞共用同一时刻的双天体引力。
function step(s: Sample, h: number): Sample {
  const { position: p, velocity: v, elapsed: t } = s;
  const a = totalGravityAcceleration(p, t);
  const b = totalGravityAcceleration(move(p, v, h / 2), t + h / 2);
  const c = totalGravityAcceleration(move(p, move(v, a, h / 2), h / 2), t + h / 2);
  const d = totalGravityAcceleration(move(p, move(v, b, h / 2), h), t + h);
  return {
    position: {
      x: p.x + h * (v.x + h * (a.x + b.x + c.x) / 6),
      y: p.y + h * (v.y + h * (a.y + b.y + c.y) / 6)
    },
    velocity: {
      x: v.x + h * (a.x + 2 * b.x + 2 * c.x + d.x) / 6,
      y: v.y + h * (a.y + 2 * b.y + 2 * c.y + d.y) / 6
    },
    elapsed: t + h
  };
}

function lunarDistance(s: Sample, moon = moonPosition(s.elapsed)): number {
  return Math.hypot(s.position.x - moon.x, s.position.y - moon.y);
}

export function predictTransfer(
  start: Sample, horizon: number, limit: number, maxSteps = 2400
): Trajectory {
  if (!Number.isFinite(horizon) || horizon <= 0 || !(limit > 0)
      || !Number.isFinite(start.position.x + start.position.y + start.velocity.x + start.velocity.y + start.elapsed)) {
    return trajectory([], "invalid");
  }
  let current = start;
  const samples = [start];
  const end = start.elapsed + Math.min(horizon, 36_000);
  let approach: LunarApproach | undefined;
  for (let i = 0; i < maxSteps && current.elapsed < end; i++) {
    const speed = magnitude(current.velocity);
    const dt = Math.min(end - current.elapsed, 24, 0.014 * magnitude(current.position) / Math.max(speed, 1),
      0.024 * lunarDistance(current) / (speed + Math.abs(MOON.angularSpeed) * MOON.orbitRadius));
    const at = (offset: number) => step(current, offset);
    const result = traceStep(current, at(dt), at, true);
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
