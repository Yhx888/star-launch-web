import { expect, test } from "vitest";
import rocketConfig from "../src/data/rocket.json";
import { FixedStepSimulator } from "../src/game/simulator";
import { shouldStage } from "../src/game/autopilot";

test("自动驾驶从点火到稳定轨道", () => {
  const simulator = new FixedStepSimulator(rocketConfig);
  simulator.controls.autopilot = true;
  simulator.ignite();
  const staged = new Set<number>();
  const trace: Array<{ t: number; altitude: number; speed: number; apoapsis: number; periapsis: number; eccentricity: number; stage: number; throttle: number }> = [];

  for (let frame = 0; frame < 180_000 && !simulator.state.orbit.stable; frame += 1) {
    const stage = simulator.state.currentStage;
    if (shouldStage(stage, simulator.state.altitude) && !staged.has(stage)) {
      staged.add(stage);
      simulator.activateStage();
      simulator.activateStage();
    }
    simulator.update(1 / 60);
    if (frame % 1_200 === 0) {
      trace.push({
        t: simulator.state.elapsed,
        altitude: simulator.state.altitude,
        speed: Math.hypot(simulator.state.velocity.x, simulator.state.velocity.y),
        apoapsis: simulator.state.orbit.apoapsis,
        periapsis: simulator.state.orbit.periapsis,
        eccentricity: simulator.state.orbit.eccentricity,
        stage: simulator.state.currentStage,
        throttle: simulator.state.throttle
      });
    }
    if (simulator.state.crashed) break;
  }

  for (const entry of trace) {
    console.log(
      `t=${entry.t.toFixed(0)}s | alt=${(entry.altitude / 1000).toFixed(1)}km | ` +
      `spd=${(entry.speed / 1000).toFixed(3)}km/s | apo=${(entry.apoapsis / 1000).toFixed(1)}km | ` +
      `per=${(entry.periapsis / 1000).toFixed(1)}km | e=${entry.eccentricity.toFixed(4)} | ` +
      `stage=${entry.stage} | throttle=${(entry.throttle * 100).toFixed(0)}%`
    );
  }

  console.log(
    `\n=== SUMMARY ===\n` +
    `total_elapsed=${simulator.state.elapsed.toFixed(2)}s\n` +
    `total_elapsed_min=${(simulator.state.elapsed / 60).toFixed(2)}min\n` +
    `stable=${simulator.state.orbit.stable}\n` +
    `crashed=${simulator.state.crashed}\n` +
    `final_apo=${(simulator.state.orbit.apoapsis / 1000).toFixed(2)}km\n` +
    `final_per=${(simulator.state.orbit.periapsis / 1000).toFixed(2)}km\n` +
    `final_eccentricity=${simulator.state.orbit.eccentricity.toFixed(6)}\n` +
    `final_stage=${simulator.state.currentStage}`
  );

  expect(simulator.state.crashed).toBe(false);
  expect(simulator.state.orbit.stable).toBe(true);
  expect(simulator.state.orbit.periapsis).toBeGreaterThanOrEqual(100_000);
  expect(simulator.state.orbit.eccentricity).toBeLessThan(0.12);
  expect(simulator.state.elapsed).toBeLessThan(3000);
});
