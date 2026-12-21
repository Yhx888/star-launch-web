import { afterEach, expect, test, vi } from "vitest";
import * as THREE from "three";
import config from "../src/data/rocket.json";
import { applyKeyAction, nudgeFlightForKey } from "../src/game/controls";
import { FixedStepSimulator } from "../src/game/simulator";
import { FlightScene, OrbitLine, rocketVisualCenterY } from "../src/render/scene";
import { mapOrbit, orbitalElements } from "../src/simulation/orbit";
import { EARTH, MOON, moonPosition, moonVelocity } from "../src/simulation/physics";

// 只替换显卡入口，实际运行镜头、缓冲区更新、分级和两种视角的投影。
let world: THREE.Scene;
let camera: THREE.OrthographicCamera;
vi.mock("three", async importOriginal => ({
  ...await importOriginal<typeof import("three")>(),
  WebGLRenderer: class {
    shadowMap = {};
    domElement = { clientWidth: 1280, clientHeight: 720, style: { setProperty() {} } };
    setClearColor() {}
    setSize() {}
    setPixelRatio() {}
    render(scene: THREE.Scene, view: THREE.OrthographicCamera) {
      world = scene;
      camera = view;
      scene.updateMatrixWorld();
      view.updateMatrixWorld();
    }
    dispose() {}
  }
}));

function launch() {
  vi.stubGlobal("devicePixelRatio", 1);
  const view = new FlightScene({} as HTMLCanvasElement, config);
  const sim = new FixedStepSimulator(config);
  sim.activateStage();
  const to = (height: number) => {
    for (let i = 0; i < 4000 && sim.state.altitude < height && !sim.state.crashed; i++) sim.update(1 / 60);
    expect(sim.state.altitude).toBeGreaterThanOrEqual(height);
  };
  const hold = (code: string, frames: number) => {
    sim.controls = applyKeyAction(sim.controls, code, true);
    sim.state = nudgeFlightForKey(sim.state, code);
    for (let i = 0; i < frames; i++) {
      sim.update(1 / 60);
      if (sim.state.orbit.stable && !sim.mission.freeFlight) sim.mission.unlockFreeFlight();
    }
    sim.controls = applyKeyAction(sim.controls, code, false);
  };
  return { sim, view, to, hold };
}

afterEach(() => vi.unstubAllGlobals());

function paths() {
  return world.children.filter((line): line is OrbitLine => line instanceof OrbitLine && line.visible)
    .map(line => {
      const start = line.geometry.getAttribute("instanceStart");
      const end = line.geometry.getAttribute("instanceEnd");
      return Array.from({ length: line.geometry.instanceCount + 1 }, (_, i) => {
        const attr = i ? end : start;
        const k = i ? i - 1 : 0;
        return new THREE.Vector3(attr.getX(k), attr.getY(k), 0).applyMatrix4(line.matrixWorld);
      });
    });
}

test.each(["ArrowRight", "ArrowLeft"])("实飞按住 %s 再反向修正，两种视角都保留两端、速度方向和完整弧形", (key) => {
  const { sim, view, to, hold } = launch();
  to(2300);
  hold(key, 48);
  hold("ArrowDown", 6);
  hold("ArrowUp", 6);
  to(16_000);
  for (const h of [16_000, 35_000, 66_000, 105_000, 134_000]) {
    to(h);
    if (h === 35_000 || h === 105_000) {
      sim.activateStage();
      view.update(sim.state, sim.state.elapsed);
      expect(paths()).toHaveLength(2);
      sim.activateStage();
      hold(key === "ArrowRight" ? "ArrowLeft" : "ArrowRight", 8);
    }
    const state = sim.state;
    const orbit = mapOrbit(state);
    for (const map of [false, true]) {
      if (view.mapMode !== map) view.toggleMapMode();
      view.update(state, state.elapsed);
      const lines = paths();
      expect(lines, `高度 ${h} 地图 ${map}`).toHaveLength(2);
      const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
      const center = rocket.localToWorld(new THREE.Vector3(0, rocketVisualCenterY(state.currentStage), 0));
      for (const [index, line] of lines.entries()) {
        const raw = index ? orbit.points : orbit.behind;
        expect(line.length).toBe(raw.length);
        const first = line[0]!;
        if (!map) expect(Math.hypot(first.x - center.x, first.y - center.y)).toBeLessThan(0.00002);
        const end = line.at(-1)!;
        const scale = Math.hypot(end.x, end.y) / EARTH.radius;
        let maxError = 0;
        for (const [i, p] of line.entries()) {
          const screen = p.clone().project(camera);
          expect(Math.max(Math.abs(screen.x), Math.abs(screen.y))).toBeLessThan(1);
          maxError = Math.max(maxError, Math.hypot(p.x - raw[i]!.x * scale, p.y - raw[i]!.y * scale));
        }
        expect(maxError * 720 / (2 * camera.top)).toBeLessThan(0.1);
      }
    }
    view.toggleMapMode();
  }
  view.dispose();
});

test("全手动方向键和两次分级入轨，收油后两种视角闭合并能恢复到关机检查点", () => {
  const { sim, view, to, hold } = launch();
  to(2_000);
  hold("ArrowRight", 50);
  to(18_000);
  hold("ArrowRight", 55);
  to(35_000);
  sim.activateStage();
  sim.activateStage();
  to(49_000);
  hold("ArrowRight", 65);
  to(65_000);
  hold("ArrowDown", 120);
  to(105_000);
  sim.activateStage();
  sim.activateStage();
  to(106_000);
  hold("ArrowDown", 120);
  const coastTo = (time: number) => {
    while (sim.state.elapsed < time && !sim.state.crashed) sim.update(1 / 60);
    expect(sim.state.crashed).toBe(false);
  };
  coastTo(193);
  hold("ArrowRight", 3);
  coastTo(216);
  hold("ArrowUp", 644);
  hold("ArrowDown", 120);
  expect(sim.controls.autopilot).toBe(false);
  expect(sim.mission.freeFlight).toBe(true);
  expect(sim.state.orbit.stable).toBe(true);
  expect(sim.state.throttle).toBe(0);
  for (const map of [false, true]) {
    if (map) view.toggleMapMode();
    view.update(sim.state, sim.state.elapsed);
    const lines = paths();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.at(-1)).toEqual(lines[0]![0]);
  }
  hold("ArrowUp", 30);
  sim.recover();
  expect(sim.state.throttle).toBe(0);
  expect(sim.state.orbit.stable).toBe(true);
  view.dispose();
});

test("月面最后五公里能看清着陆轨迹，贴地时尾焰仍在月面上方", () => {
  const { sim, view } = launch();
  sim.enterFreeFlight();
  const moon = moonPosition(0);
  const v = moonVelocity(0);
  for (const height of [4600, 300, 100, 15]) {
    const position = { x: moon.x, y: moon.y + MOON.radius + height };
    const velocity = { x: v.x + 1, y: v.y - 550 };
    view.update({
      ...sim.state, position, velocity, angle: Math.PI / 2, ignited: true, throttle: 0.75,
      altitude: Math.hypot(position.x, position.y) - EARTH.radius, orbit: orbitalElements({ position, velocity })
    }, 0);
    const line = paths()[0]!;
    if (height === 4600) expect(line[0]!.distanceTo(line.at(-1)!) * 360 / camera.top).toBeGreaterThan(100);
    const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
    const flame = rocket.children.find(o => o instanceof THREE.Mesh && o.children.length)!;
    const tip = flame.localToWorld(new THREE.Vector3(0, 1.2, 0));
    expect(tip.y).toBeGreaterThanOrEqual((moon.y + MOON.radius) * 1e-5 - 1e-9);
  }
  view.dispose();
});

test("整条预测线纳入镜头后，16 至 35 公里自动上升仍有明显屏幕位移", () => {
  const { sim, view, to } = launch();
  sim.controls.autopilot = true;
  const screenY = (h: number) => {
    to(h);
    view.update(sim.state, sim.state.elapsed);
    return (1 - paths()[0]![0]!.project(camera).y) * 360;
  };
  const mid = screenY(16_000);
  expect(mid - screenY(35_000)).toBeGreaterThan(50);
  view.dispose();
});

test("低空转向并开启预估后，主线仍然清晰，箭体和尾焰都留在地面以上", () => {
  const { sim, view, to, hold } = launch();
  view.toggleBurnPreview();
  to(2000);
  hold("ArrowRight", 50);
  for (const h of [3100, 16_000, 35_000]) {
    if (h === 35_000) {
      to(18_000);
      hold("ArrowRight", 55);
    }
    to(h);
    view.update(sim.state, 0);
    const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
    const flame = rocket.children.find(o => o instanceof THREE.Mesh && o.children.length)!;
    const tip = flame.localToWorld(new THREE.Vector3(0, 1.2, 0));
    expect(Math.hypot(tip.x, tip.y)).toBeGreaterThanOrEqual(EARTH.radius * 1e-5 - 1e-9);
    expect(flame.scale.y).toBeGreaterThan(0.2);
    const mainArc = paths()[1]!;
    const extent = mainArc.map(p => p.project(camera).y);
    expect((Math.max(...extent) - Math.min(...extent)) * 360).toBeGreaterThan(140);
  }
  view.dispose();
});

test("沿地平线入轨点火时，喷口与地表的距离不能截短平行喷焰", () => {
  const { sim, view } = launch();
  sim.enterFreeFlight();
  sim.ignite();
  view.update(sim.state, 0);
  const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
  const flame = rocket.children.find(o => o instanceof THREE.Mesh && o.children.length)!;
  expect(flame.scale.y).toBeCloseTo(1.1);
  view.dispose();
});

test("大幅左转后滑过远地点，文字避开箭身，下降时箭尾不提前进入地面", () => {
  const { sim, view, to, hold } = launch();
  to(2000);
  hold("ArrowLeft", 80);
  to(16_000);
  hold("ArrowRight", 30);
  hold("ArrowDown", 120);
  for (let n = 0; n < 3000 && sim.state.prevRadialVel > 0; n++) sim.update(1 / 60);
  view.update(sim.state, 0);
  const marker = view.mapMarker("ap");
  expect(marker).toBeDefined();
  expect(Math.abs(marker?.labelOffset ?? 0)).toBeGreaterThan(90);
  for (let n = 0; n < 3000 && sim.state.altitude > 9_000; n++) sim.update(1 / 60);
  view.update(sim.state, 0);
  const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
  const nozzle = rocket.localToWorld(new THREE.Vector3());
  expect(Math.hypot(nozzle.x, nozzle.y)).toBeGreaterThan(EARTH.radius * 1e-5);
  view.dispose();
});

test("越过逃逸速度的全景下，箭体和尾焰仍在地球前方可见，锚点不漂移", () => {
  const { sim, view, to, hold } = launch();
  to(2400);
  hold("ArrowLeft", 12);
  for (const h of [35_000, 105_000]) {
    to(h);
    sim.activateStage();
    sim.activateStage();
  }
  for (let n = 0; n < 3000 && Number.isFinite(sim.state.orbit.apoapsis); n++) sim.update(1 / 60);
  expect(sim.state.orbit.apoapsis).toBe(Infinity);
  view.update(sim.state, sim.state.elapsed);
  const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
  const flame = rocket.children.find(o => o instanceof THREE.Mesh && o.children.length)!;
  expect(flame.scale.y).toBeGreaterThan(0.25);
  const tip = flame.localToWorld(new THREE.Vector3(0, 1.2, 0));
  expect(Math.hypot(tip.x, tip.y, tip.z + 3)).toBeGreaterThan(EARTH.radius * 1e-5);
  const center = rocket.localToWorld(new THREE.Vector3(0, rocketVisualCenterY(2), 0)).project(camera);
  const start = paths()[0]![0]!.project(camera);
  expect(Math.hypot(center.x - start.x, center.y - start.y) * 640).toBeLessThan(0.1);
  view.dispose();
});

test("入轨变焦和开启推力预估不能让轨迹锚点滑向喷口", () => {
  const { view, sim, to, hold } = launch();
  to(3000);
  hold("ArrowRight", 45);
  to(16_000);
  view.toggleBurnPreview();
  for (const orbit of [false, true]) {
    if (orbit) sim.enterFreeFlight();
    view.update(sim.state, sim.state.elapsed);
    const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
    const center = rocket.localToWorld(new THREE.Vector3(0, rocketVisualCenterY(sim.state.currentStage), 0));
    const start = paths()[0]![0]!;
    expect(Math.hypot(start.x - center.x, start.y - center.y) * 360 / camera.top).toBeLessThan(0.1);
  }
  view.dispose();
});

test("火箭视角中点火和分级不重画另一条主轨迹，推力预估独立开关", () => {
  const { sim, view, to, hold } = launch();
  to(2500);
  hold("ArrowRight", 55);
  to(35_000);
  view.update(sim.state, 0);
  const primary = paths();
  view.toggleBurnPreview();
  view.update(sim.state, 1);
  expect(paths()).toHaveLength(3);
  expect(paths().slice(0, 2)).toEqual(primary);
  sim.activateStage();
  view.update(sim.state, 2);
  expect(paths()).toEqual(primary);
  sim.activateStage();
  view.update(sim.state, 3);
  expect(paths()).toHaveLength(3);
  expect(paths().slice(0, 2)).toEqual(primary);
  view.dispose();
});
