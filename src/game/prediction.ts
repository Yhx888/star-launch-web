import type { FlightState, RocketConfig } from "../simulation/types";
import { dot, magnitude } from "../simulation/vector";
import { EARTH } from "../simulation/physics";
import { forecastFlight } from "../simulation/flight";
import { mapOrbit } from "../simulation/orbit";

function smoothstep(value: number, min: number, max: number) {
  const t = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

export function predictionTiming(
  state: Pick<FlightState, "position" | "velocity" | "altitude" | "ignited" | "throttle">
): { horizon: number; dt: number } {
  const speedSq = dot(state.velocity, state.velocity);
  const radius = magnitude(state.position);
  const energy = 0.5 * speedSq - EARTH.mu / radius;
  const coasting = !state.ignited || state.throttle <= 0;
  if (energy < 0 && coasting) {
    const semiMajorAxis = -EARTH.mu / (2 * energy);
    const orbitalPeriod = 2 * Math.PI * Math.sqrt(semiMajorAxis ** 3 / EARTH.mu);
    // 恰好覆盖一圈：多出的弧段会与起点段重叠形成首尾交错
    return { horizon: orbitalPeriod, dt: orbitalPeriod / 600 };
  }
  if (!coasting) {
    // 推力飞行时用中等预测窗口：低空位移渲染使差异清晰可见
    const altFactor = smoothstep(state.altitude, 0, 100_000);
    return { horizon: 60 + altFactor * 5000, dt: 0.3 + altFactor * 1.5 };
  }
  // 滑行但未束缚（energy >= 0）
  const altFactor = smoothstep(state.altitude, 0, 100_000);
  const speedFactor = smoothstep(Math.sqrt(speedSq), 0, 4000);
  const blendFactor = Math.max(altFactor, speedFactor);
  return { horizon: 300 + blendFactor * 5100, dt: 0.3 + blendFactor * 1.7 };
}

export interface SceneFrame {
  readonly state: FlightState;
  readonly primary?: ReturnType<typeof mapOrbit>;
  readonly burn?: ReturnType<typeof forecastFlight>;
}

/** 只保留本次飞行的最新状态。同一时刻可能分级或转向，不能用 elapsed 作键。 */
export class FlightPredictions {
  private base?: SceneFrame;
  private powered?: SceneFrame;

  constructor(private readonly config: RocketConfig) {}

  read(state: FlightState, preview: boolean): SceneFrame {
    if (this.base?.state !== state) {
      const active = !state.landed && !state.crashed && state.altitude > 0;
      this.base = { state, primary: active ? mapOrbit(state) : undefined };
      this.powered = undefined;
    }
    if (!preview || !this.base.primary || !state.ignited || state.throttle <= 0) return this.base;
    if (!this.powered) {
      const { horizon, dt } = predictionTiming(state);
      this.powered = { ...this.base, burn: forecastFlight(state, this.config, horizon, dt) };
    }
    return this.powered;
  }
}
