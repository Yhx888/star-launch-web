import { EARTH, MOON, MOON_SOI_RADIUS, moonPosition, moonVelocity, totalGravityAcceleration } from "./physics";
import type { FlightPath } from "./orbit";
import type { Vector2 } from "./types";
import { magnitude } from "./vector";

type Sample = { position: Vector2; velocity: Vector2; elapsed: number };

function smooth(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

/** 整次预报使用同一参考系。高速飞掠保持地心惯性系，着陆时相对月面显示。 */
export function coastFrame(state: Sample) {
  const start = moonPosition(state.elapsed);
  const speed = moonVelocity(state.elapsed);
  const d = Math.hypot(state.position.x - start.x, state.position.y - start.y);
  const v = Math.hypot(state.velocity.x - speed.x, state.velocity.y - speed.y);
  const follow = smooth((MOON_SOI_RADIUS - d) / 3_000_000) * smooth((8_000 - v) / 3_000);
  const epoch = (t: number) => state.elapsed + (t - state.elapsed) * (1 - follow);
  const project = (p: Vector2, t: number, moon: Vector2) => {
    if (!follow) return p;
    const center = follow === 1 ? start : moonPosition(epoch(t));
    return { x: p.x + (center.x - moon.x), y: p.y + (center.y - moon.y) };
  };
  return { follow, epoch, project };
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
  start: Sample, period: number, limit: number, frame = coastFrame(start)
): FlightPath {
  let current = start;
  const points = [start.position];
  const end = start.elapsed + Math.min(period, 36_000);
  const stopped = (s: Sample) => {
    const radius = magnitude(s.position);
    return radius <= EARTH.radius || radius >= limit || lunarDistance(s) <= MOON.radius;
  };
  let closest = Math.min(MOON_SOI_RADIUS, lunarDistance(start));
  let encounterTime: number | undefined;
  for (let i = 0; i < 2400 && current.elapsed < end; i++) {
    const speed = magnitude(current.velocity);
    const dt = Math.min(end - current.elapsed, 24, 0.014 * magnitude(current.position) / Math.max(speed, 1),
      0.024 * lunarDistance(current) / (speed + Math.abs(MOON.angularSpeed) * MOON.orbitRadius));
    let next = step(current, dt);
    const hit = stopped(next);
    if (hit) {
      let lo = 0, hi = dt;
      for (let n = 0; n < 32; n++) {
        const mid = (lo + hi) / 2;
        if (stopped(step(current, mid))) hi = mid;
        else lo = mid;
      }
      next = step(current, lo);
    }
    const moon = moonPosition(next.elapsed);
    const dist = lunarDistance(next, moon);
    points.push(frame.project(next.position, next.elapsed, moon));
    if (dist < closest) {
      closest = dist;
      encounterTime = frame.epoch(next.elapsed);
    }
    if (hit || next.elapsed <= current.elapsed) break;
    current = next;
  }
  return { points, encounterTime };
}
