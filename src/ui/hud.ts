import type { FlightSession } from "../game/session";
import type { FlightScene } from "../render/scene";
import type { FlightPhase } from "../simulation/types";
import { approachLabel, formatAcceleration, formatAltitude, formatApsis, formatSignedSpeed, formatSpeed, phaseName, trajectoryLabel } from "./format";
import { flightGuidance } from "./guidance";

type Frame = ReturnType<FlightSession["frame"]>;
type Overlay = Pick<FlightScene, "mapMode" | "mapMarker" | "extensionMarker" | "encounterMarker">;

export const byId = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`缺少界面元素：${id}`);
  return element as T;
};

function write(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

function hide(element: HTMLElement, hidden: boolean): void {
  if (element.hidden !== hidden) element.hidden = hidden;
}

function pressed(element: HTMLElement, active: boolean): void {
  if (element.getAttribute("aria-pressed") !== String(active)) element.setAttribute("aria-pressed", String(active));
}

const phaseOrder: FlightPhase[] = ["READY", "ASCENT", "MAX_Q", "STAGE_1", "SPACE", "INSERTION", "ORBIT", "FREE_FLIGHT"];

export function createHud() {
  const progress = document.querySelectorAll(".mission-progress i");
  const stages = document.querySelectorAll<HTMLElement>(".stage-stack li");
  const buttons = ["stage-button", "time-button", "autopilot-button"].map(id => byId<HTMLButtonElement>(id));
  const burn = byId("burn-legend");
  const status = byId("path-status");
  const arrow = byId("path-extension");
  const encounterLabel = byId("encounter");

  return (frame: Frame, overlay: Overlay) => {
    const { state, phase, autopilot, pilotPhase, wait, primary: forecast } = frame;
    const phaseIndex = Math.max(1, phaseOrder.indexOf(phase) + 1);
    const ap = state.altitude > 0 ? formatApsis(state.orbit.apoapsis) : "--";
    const pe = state.altitude > 0 ? formatApsis(state.orbit.periapsis) : "--";
    write(byId("altitude"), formatAltitude(state.altitude));
    write(byId("speed"), formatSpeed(frame.speed));
    write(byId("vertical-speed"), formatSignedSpeed(frame.verticalSpeed));
    write(byId("acceleration"), formatAcceleration(state.acceleration));
    write(byId("dynamic-pressure"), `${(state.dynamicPressure / 1_000).toFixed(1)} kPa`);
    write(byId("apoapsis"), ap);
    write(byId("periapsis"), pe);
    write(byId("phase-name"), state.landed ? "月面着陆" : phaseName(phase, state.orbit.apoapsis));
    write(byId("flight-mode"), state.landed ? "任务完成" : autopilot ? "自动驾驶" : "手动驾驶");
    write(byId("phase-index"), String(phaseIndex).padStart(2, "0"));
    byId("throttle-fill").style.width = `${state.throttle * 100}%`;
    write(byId("throttle-value"), `${Math.round(state.throttle * 100)}%`);
    write(byId("time-value"), `${frame.timeScale}×`);
    for (const button of buttons) {
      if (button.disabled !== state.landed) button.disabled = state.landed;
    }
    pressed(byId("autopilot-button"), autopilot);
    const guidance = flightGuidance(state, phase, autopilot, pilotPhase, wait);
    write(byId("guide-title"), guidance.title);
    write(byId("guide-detail"), guidance.detail);
    hide(byId("map-legend"), !forecast);
    hide(burn, !state.ignited || state.throttle <= 0);
    if (!burn.hidden) {
      pressed(burn, !!frame.burn);
      write(burn, frame.burn ? `− 继续推进 ${Math.round(frame.burnSeconds)} 秒` : "+ 推力预估");
    }

    for (const key of ["ap", "pe"] as const) {
      const label = byId(key);
      const marker = overlay.mapMarker(key);
      hide(label, !marker);
      if (!marker) continue;
      label.style.setProperty("--label-offset", `${marker.labelOffset}px`);
      label.style.left = `${marker.x}px`;
      label.style.top = `${marker.y}px`;
      label.classList.toggle("above", marker.y <= innerHeight / 2);
      write(label, key === "ap" ? `远地点 ${ap}` : `近地点 ${pe}`);
    }

    hide(status, !overlay.mapMode || !forecast);
    if (!status.hidden && forecast) write(status, trajectoryLabel(forecast.end, state.orbit.apoapsis));
    const extension = overlay.extensionMarker;
    hide(arrow, !extension);
    if (extension) {
      arrow.style.transform = `translate(${extension.x}px, ${extension.y}px) rotate(${extension.direction}rad)`;
    }
    const encounter = overlay.encounterMarker;
    hide(encounterLabel, !encounter || !forecast?.approach);
    if (encounter && forecast?.approach) {
      write(encounterLabel, approachLabel(forecast.approach));
      encounterLabel.style.left = `${encounter.x}px`;
      encounterLabel.style.top = `${encounter.y}px`;
    }

    progress.forEach((item, index) => item.classList.toggle("active", index < phaseIndex));
    stages.forEach(item => {
      const stage = Number(item.dataset.stage);
      item.classList.toggle("active", stage === state.currentStage);
      item.classList.toggle("spent", stage < state.currentStage);
    });
  };
}
