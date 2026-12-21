import type { Vector2 } from "./types";

export const add = (a: Vector2, b: Vector2): Vector2 => ({ x: a.x + b.x, y: a.y + b.y });
export const scale = (vector: Vector2, factor: number): Vector2 => ({ x: vector.x * factor, y: vector.y * factor });
export const dot = (a: Vector2, b: Vector2): number => a.x * b.x + a.y * b.y;
export const magnitude = (vector: Vector2): number => Math.hypot(vector.x, vector.y);

export function normalize(vector: Vector2): Vector2 {
  const length = magnitude(vector);
  return length === 0 ? { x: 0, y: 0 } : scale(vector, 1 / length);
}
