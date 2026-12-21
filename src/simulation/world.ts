import { EARTH, MOON, MOON_SOI_RADIUS, gravityAcceleration, moonPosition, totalGravityAcceleration } from "./physics";
import type { Motion, Vector2 } from "./types";

export type Body = "earth" | "moon";

/** 月心段在地心坐标中推进，必须加回月心的公转加速度，才能只受月心引力。 */
export function coastGravity(p: Vector2, time: number, body?: Body): Vector2 {
  if (!body) return totalGravityAcceleration(p, time);
  if (body === "earth") return gravityAcceleration(p);
  const m = moonPosition(time);
  const x = m.x - p.x, y = m.y - p.y;
  const k = MOON.mu / Math.max(1, Math.hypot(x, y)) ** 3;
  const w2 = MOON.angularSpeed ** 2;
  return { x: k * x - w2 * m.x, y: k * y - w2 * m.y };
}

export function relativeMotion(s: Motion, body: Body) {
  const moon = body === "moon" ? moonPosition(s.elapsed) : undefined;
  const x = s.position.x - (moon?.x ?? 0);
  const y = s.position.y - (moon?.y ?? 0);
  const vx = s.velocity.x + (moon?.y ?? 0) * MOON.angularSpeed;
  const vy = s.velocity.y - (moon?.x ?? 0) * MOON.angularSpeed;
  return {
    gap: Math.hypot(x, y) - (moon ? MOON.radius : EARTH.radius),
    radial: x * vx + y * vy,
    speed: Math.hypot(vx, vy)
  };
}

// 用调用方的积分器在同一物理步内定位事件。返回边界外最后一个安全样本。
export function boundary<T extends Motion>(dt: number, at: (offset: number) => T, reached: (p: T) => boolean): T {
  let lo = 0, hi = dt;
  for (let i = 0; i < 36; i++) {
    const mid = (lo + hi) / 2;
    if (reached(at(mid))) hi = mid;
    else lo = mid;
  }
  return at(lo);
}

const sphereHeight = MOON_SOI_RADIUS - MOON.radius;

export function primaryBody(s: Motion): Body {
  if (s.position.x ** 2 + s.position.y ** 2 < (MOON.orbitRadius - MOON_SOI_RADIUS) ** 2) return "earth";
  const { gap, radial } = relativeMotion(s, "moon");
  // 界面点按穿越方向归属下一段，避免浮点舍入导致同一事件反复触发。
  if (Math.abs(gap - sphereHeight) < 1e-4) return radial < 0 ? "moon" : "earth";
  return gap < sphereHeight ? "moon" : "earth";
}

export function sphereCrossing<T extends Motion>(from: Motion, to: T, at: (offset: number) => T, body: Body) {
  if (body === "earth" && to.position.x ** 2 + to.position.y ** 2 < (MOON.orbitRadius - MOON_SOI_RADIUS) ** 2
      && from.position.x ** 2 + from.position.y ** 2 < (MOON.orbitRadius - MOON_SOI_RADIUS) ** 2) return;
  const end = relativeMotion(to, "moon");
  const dt = to.elapsed - from.elapsed;
  if (Math.abs(end.gap - sphereHeight) > (end.speed + 100) * dt) return;
  const entered = (s: T) => body === "earth"
    ? relativeMotion(s, "moon").gap < sphereHeight : relativeMotion(s, "moon").gap > sphereHeight;
  let hi = dt;
  if (!entered(to)) {
    // 两端都在界外的擦边飞掠，先定位距离极值。
    const sign = body === "earth" ? 1 : -1;
    if (sign * end.radial <= 0 || sign * relativeMotion(from, "moon").radial >= 0) return;
    const turn = boundary(dt, at, s => sign * relativeMotion(s, "moon").radial >= 0);
    if (!entered(turn)) return;
    hi = turn.elapsed - from.elapsed;
  }
  const edge = boundary(hi, at, entered);
  if (edge.elapsed > from.elapsed) return edge;
}

export function traceStep<T extends Motion>(
  from: Motion, to: T, at: (offset: number) => T, trackApproach = false
): { sample: T; impact?: Body; closest?: T } {
  let sample = to;
  let impact: Body | undefined, closest: T | undefined;
  for (const body of ["earth", "moon"] as const) {
    const end = relativeMotion(sample, body);
    const dt = sample.elapsed - from.elapsed;
    const track = trackApproach && body === "moon";
    // 普通实飞步远短于到达表面的时间，只在可能触地时细查。
    if (!track && end.gap > (end.speed + 100) * dt) continue;
    let hi = dt;
    if (end.gap > 0) {
      if (end.radial < 0 || relativeMotion(from, body).radial >= 0) continue;
      // 两端都在表面外仍可能掠入天体。先求相对径向速度的零点。
      const near = boundary(dt, at, p => relativeMotion(p, body).radial >= 0);
      if (relativeMotion(near, body).gap > 0) {
        if (track) closest = near;
        continue;
      }
      hi = near.elapsed - from.elapsed;
    } else if (end.gap === 0 && end.radial >= 0) continue;
    sample = boundary(hi, at, p => relativeMotion(p, body).gap <= 0);
    impact = body;
  }
  return { sample, impact, closest };
}
