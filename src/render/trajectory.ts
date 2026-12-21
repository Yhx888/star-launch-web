import type { Motion, Vector2 } from "../simulation/types";
import type { Trajectory } from "../simulation/transfer";
import { MOON, MOON_SOI_RADIUS, distanceToMoonSurface, moonPosition, moonVelocity } from "../simulation/physics";

function smooth(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

/** 只对全程留在近月区的预报随月显示，否则平移会把返地落点也带走。 */
export function trajectoryFrame(state: Motion, path: Trajectory, maxFollow = 1) {
  const start = moonPosition(state.elapsed);
  const speed = moonVelocity(state.elapsed);
  const v = Math.hypot(state.velocity.x - speed.x, state.velocity.y - speed.y);
  let extent = 0;
  for (const sample of path.samples) {
    extent = Math.max(extent, distanceToMoonSurface(sample.position, sample.elapsed) + MOON.radius);
    if (extent >= MOON_SOI_RADIUS) break;
  }
  const follow = path.end === "lunar-closed" ? 1 :
    Math.min(maxFollow, smooth((MOON_SOI_RADIUS - extent) / 3_000_000) * smooth((8_000 - v) / 3_000));
  const epoch = (t: number) => state.elapsed + (t - state.elapsed) * (1 - follow);
  // 投影只生成显示坐标，保留原始时间、速度和惯性系位置用于事件判定与回放。
  const forward = !follow ? path.points : path.samples.map(({ position, elapsed }) => {
    const moon = moonPosition(elapsed);
    const center = follow === 1 ? start : moonPosition(epoch(elapsed));
    return { x: position.x + (center.x - moon.x), y: position.y + (center.y - moon.y) };
  });
  const backward = (points: Vector2[]) => {
    if (!follow || !points.length) return points;
    if (follow === 1) return [];
    const end = (points.length - 1) * (1 - follow);
    const i = Math.floor(end);
    const a = points[i]!, b = points[i + 1] ?? a;
    return [...points.slice(0, i + 1), { x: a.x + (b.x - a.x) * (end - i), y: a.y + (b.y - a.y) * (end - i) }];
  };
  return { forward, backward, epoch, follow };
}
