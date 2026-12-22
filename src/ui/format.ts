import type { FlightPhase } from "../simulation/types";
import type { LunarApproach, PathEnd } from "../simulation/transfer";

const PHASE_NAMES: Record<FlightPhase, string> = {
  READY: "发射准备",
  ASCENT: "穿云上升",
  MAX_Q: "最大动压",
  STAGE_1: "一级分离",
  SPACE: "冲出大气",
  INSERTION: "轨道注入",
  ORBIT: "稳定轨道",
  FREE_FLIGHT: "自由飞行"
};

export function phaseName(phase: FlightPhase, apoapsis?: number): string {
  if (apoapsis === Infinity) return "地心逃逸";
  return PHASE_NAMES[phase];
}

export function formatAltitude(value: number): string {
  if (!Number.isFinite(value)) return "--";
  return value >= 10_000 ? `${(value / 1_000).toFixed(1)} km` : `${Math.max(0, Math.round(value))} m`;
}

export function formatApsis(value: number): string {
  if (value === Infinity) return "逃逸";
  if (value < 0) return "地表以下";
  return formatAltitude(value);
}

export function formatThrottle(value: number): string {
  return value > 0 && value < .01 ? "<1%" : `${Math.round(value * 100)}%`;
}

export function formatSpeed(value: number): string {
  if (!Number.isFinite(value)) return "--";
  return value >= 1_000 ? `${(value / 1_000).toFixed(2)} km/s` : `${Math.round(value)} m/s`;
}

export function formatSignedSpeed(value: number): string {
  if (!Number.isFinite(value)) return "--";
  const sign = value > 0 ? "+" : "";
  if (Math.abs(value) >= 1_000) return `${sign}${(value / 1_000).toFixed(2)} km/s`;
  return `${sign}${Math.round(value)} m/s`;
}

export function formatAcceleration(value: number): string {
  if (!Number.isFinite(value)) return "--";
  return `${value.toFixed(1)} m/s²`;
}

export function trajectoryLabel(end: PathEnd, apoapsis: number): string {
  switch (end) {
    case "earth-impact": return "落回地表";
    case "moon-impact": return "抵达月面";
    case "closed": return "环绕地球";
    case "lunar-closed": return "环绕月球";
    case "range": return apoapsis === Infinity ? "逃逸 · 向外延伸" : "超出范围 · 继续延伸";
    case "time": return "预报时限 · 继续延伸";
    case "budget": return "步数上限 · 继续延伸";
    case "invalid": return "预报异常";
    case "inactive": return "";
  }
}

export function approachLabel(event: LunarApproach): string {
  if (event.kind === "impact") return "预计触月";
  const distance = event.altitude >= 10_000 ? Math.round(event.altitude / 1000) + " km" : formatAltitude(event.altitude);
  return "掠月 · " + distance;
}
