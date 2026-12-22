import { afterEach, expect, test, vi } from "vitest";
import * as THREE from "three";
import config from "../src/data/rocket.json";
import { applyKeyAction, nudgeFlightForKey } from "../src/game/controls";
import { FlightPredictions } from "../src/game/prediction";
import type { FlightState } from "../src/simulation/types";
import { FixedStepSimulator } from "../src/game/simulator";
import { FlightScene, MAP_SCALE, OrbitLine, rocketVisualCenterY } from "../src/render/scene";
import { mapOrbit, orbitalElements } from "../src/simulation/orbit";
import { returning, escaping, lunarImpact, lunarDeparture } from "./flight-cases";
import { approachLabel, trajectoryLabel } from "../src/ui/format";
import { EARTH, MOON, moonPosition, moonVelocity } from "../src/simulation/physics";

// 只替换显卡入口，实际运行镜头、缓冲区更新、分级和两种视角的投影。
let world: THREE.Scene;
let camera: THREE.OrthographicCamera;
const skyStyle = new Map<string, string>();
let width = 1280;
let reads = 0;
const compile = vi.fn();
vi.mock("three", async importOriginal => ({
  ...await importOriginal<typeof import("three")>(),
  WebGLRenderer: class {
    shadowMap = {};
    compile = compile;
    info = { render: { frame: 0, triangles: 1 }, memory: { geometries: 0 } };
    getContext() { return { isContextLost: () => false }; }
    domElement = { get clientWidth() { reads++; return width; }, get clientHeight() { reads++; return 720; },
      style: { setProperty() {} },
      parentElement: { style: { setProperty: (key: string, value: string) => skyStyle.set(key, value) } } };
    setClearColor() {}
    setSize() {}
    setPixelRatio() {}
    render(scene: THREE.Scene, view: THREE.OrthographicCamera) {
      this.info.render.frame++;
      world = scene;
      camera = view;
      scene.updateMatrixWorld();
      view.updateMatrixWorld();
    }
    dispose() {}
  }
}));

const forecasts = new FlightPredictions(config);
function render(view: FlightScene, state: FlightState, time: number) {
  view.update(forecasts.read(state, view.burnPreview), time);
}

function launch(model?: FlightState["gravityModel"]) {
  vi.stubGlobal("devicePixelRatio", 1);
  const view = new FlightScene({} as HTMLCanvasElement, config);
  const sim = new FixedStepSimulator(config, model);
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

afterEach(() => { width = 1280; vi.unstubAllGlobals(); });

test("首帧前已提交月球和预报材质的编译，换视角时不重复预热", () => {
  compile.mockClear();
  const { view, sim } = launch();
  expect(compile).toHaveBeenCalledTimes(1);
  const scene: THREE.Scene = compile.mock.calls[0]![0];
  expect(scene.children.some(o => o instanceof THREE.Mesh && o.material.defines?.LUNAR)).toBe(true);
  expect(scene.children.filter(o => o instanceof OrbitLine)).toHaveLength(3);
  view.toggleMapMode();
  render(view, sim.state, 0);
  expect(compile).toHaveBeenCalledTimes(1);
  view.dispose();
});

test("日间火箭视角与全局地图各自同步弹道和推力图例的颜色", () => {
  const { view, sim, to } = launch();
  to(3000);
  view.toggleBurnPreview();
  render(view, sim.state, 0);
  expect(skyStyle.get("--path-ink")).toBe("#064863");
  expect(skyStyle.get("--burn-ink")).toBe("#cf532c");
  view.toggleMapMode();
  render(view, sim.state, 0);
  expect(skyStyle.get("--path-ink")).toBe("#e4f9ed");
  expect(skyStyle.get("--burn-ink")).toBe("#ffb65c");
  view.dispose();
});

test("视口只在尺寸变更时读取，帧内标记、取景和验收复用同一尺寸", () => {
  const { sim, view } = launch("patched");
  sim.enterFreeFlight();
  view.toggleMapMode();
  reads = 0;
  render(view, sim.state, 1);
  view.mapMarker("ap");
  view.mapMarker("pe");
  view.inspectFrame(sim.state);
  expect.soft(reads).toBe(0);
  width = 1024;
  view.resize();
  render(view, sim.state, 2);
  expect(camera.right / camera.top).toBeCloseTo(1024 / 720);
  expect(reads).toBe(2);
  view.dispose();
});

test("大气只保留内外边界，三级箭体各自合批，细节不增加逐件绘制", () => {
  const { sim, view } = launch("patched");
  render(view, sim.state, 0);
  const air = world.children.find(o => o instanceof THREE.Mesh && o.geometry instanceof THREE.RingGeometry) as THREE.Mesh;
  expect.soft(air.geometry.index!.count / 3).toBeLessThanOrEqual(8192);
  const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
  const stages = rocket.children.filter(o => o instanceof THREE.Group);
  expect(stages).toHaveLength(3);
  for (const stage of stages) {
    expect.soft(stage.children.length).toBeLessThanOrEqual(2);
  }
  view.dispose();
});

test("小于百分之一的微推力不会显示成大尾焰，箭体尺寸不受影响", () => {
  const { sim, view } = launch("patched");
  sim.enterFreeFlight();
  const state = { ...sim.state, ignited: true, throttle: .002 };
  render(view, state, 0);
  const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
  const flame = rocket.children.find(o => o instanceof THREE.Mesh && o.children.length)!;
  expect(flame.visible).toBe(true);
  expect(flame.scale.y).toBeGreaterThan(0);
  expect(flame.scale.y).toBeLessThan(.1);
  expect(view.inspectFrame(state).lengthError).toBeLessThan(.01);
  view.dispose();
});

test("首页单独取景突出发射港，进入驾驶后立即恢复固定箭长和中心", () => {
  const { sim, view } = launch("patched");
  sim.restart();
  view.update(forecasts.read(sim.state, false), 0, true);
  const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
  const tip = rocket.localToWorld(new THREE.Vector3(0, rocketVisualCenterY(0) * 2, 0)).project(camera);
  const base = rocket.localToWorld(new THREE.Vector3()).project(camera);
  expect((tip.y - base.y) * 360).toBeGreaterThan(160);
  expect(tip.x).toBeGreaterThan(0.25);
  expect(tip.y).toBeLessThan(0.85);
  render(view, sim.state, 0);
  expect(view.inspectFrame(sim.state).centerError).toBeLessThan(0.01);
  expect(view.inspectFrame(sim.state).lengthError).toBeLessThan(0.01);
  view.dispose();
});

test("发射港的近岸帆船与台基一同缩小，升空后不留下固定大小的船", () => {
  const { sim, view, to } = launch();
  const spans: number[] = [];
  for (const h of [0, 450]) {
    to(h);
    render(view, sim.state, sim.state.elapsed);
    const port = world.children.find(o => o instanceof THREE.Group && o.children.some(c =>
      c instanceof THREE.Mesh && c.material instanceof THREE.MeshBasicMaterial && c.material.vertexColors))!;
    const pier = port.localToWorld(new THREE.Vector3(-8.44, -4.48, 0)).project(camera);
    const edge = new THREE.Box3().setFromObject(port).min.project(camera);
    expect(edge.x).toBeLessThan(pier.x * 1.7);
    spans.push(pier.x - edge.x);
  }
  expect(spans[1]!).toBeLessThan(spans[0]! * .25);
  view.dispose();
});

test("垂直点火时主线和推力线重合，仍能同时辨认两种颜色", () => {
  const { sim, view, to } = launch();
  view.toggleBurnPreview();
  to(450);
  for (let i = 0; i < 2; i++) {
    render(view, sim.state, 0);
    const lines = world.children.filter((o): o is OrbitLine => o instanceof OrbitLine && o.visible);
    const burn = lines.find(o => o.position.z === .1)!;
    const main = lines.find(o => o.position.z === .2)!;
    expect(burn.material.linewidth - main.material.linewidth).toBeGreaterThanOrEqual(2);
    view.toggleMapMode();
  }
  view.dispose();
});

test("海湾淡出时水线始终接近发射台，背景覆盖顶边，大气与地球同步显现", () => {
  const { sim, view, to } = launch("patched");
  for (const h of [25, 110, 230, 445, 850, 1420]) {
    to(h);
    render(view, sim.state, sim.state.elapsed);
    const horizon = .5 * (1 - new THREE.Vector3(0, EARTH.radius * MAP_SCALE, 0).project(camera).y);
    const waterline = .59 * Number(skyStyle.get("--coast-scale"));
    expect.soft(Math.abs(waterline - horizon)).toBeLessThan(.02);
    const air = world.children.find(o => o instanceof THREE.Mesh && o.geometry instanceof THREE.RingGeometry) as THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial>;
    expect.soft(air.material.uniforms.opacity?.value ?? -1).toBeCloseTo(1 - Number(skyStyle.get("--bay")), 2);
  }
  view.dispose();
});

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
      render(view, sim.state, sim.state.elapsed);
      expect(paths()).toHaveLength(2);
      sim.activateStage();
      hold(key === "ArrowRight" ? "ArrowLeft" : "ArrowRight", 8);
    }
    const state = sim.state;
    const orbit = mapOrbit(state);
    for (const map of [false, true]) {
      if (view.mapMode !== map) view.toggleMapMode();
      render(view, state, state.elapsed);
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
          if (map) expect(Math.max(Math.abs(screen.x), Math.abs(screen.y))).toBeLessThan(1);
          maxError = Math.max(maxError, Math.hypot(p.x - raw[i]!.x * scale, p.y - raw[i]!.y * scale));
        }
        expect(maxError * 720 / (2 * camera.top)).toBeLessThan(0.1);
      }
    }
    view.toggleMapMode();
  }
  view.dispose();
});

test.each(["patched", "perturbed"] as const)("%s 全手动方向键和两次分级入轨，收油后两种视角闭合并能恢复到关机检查点", model => {
  const { sim, view, to, hold } = launch(model);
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
    render(view, sim.state, sim.state.elapsed);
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

test("月面接触阴影随真实落点转动，在地图上关闭", () => {
  const { sim, view } = launch();
  const moon = moonPosition(0);
  render(view, sim.state, 0);
  const disc = world.children.find(o => o instanceof THREE.Mesh && o.material.defines?.LUNAR) as THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>;
  for (const angle of [.63, 2.3]) {
    const x = Math.cos(angle), y = Math.sin(angle);
    const state = { ...sim.state, position: { x: moon.x + MOON.radius * x, y: moon.y + MOON.radius * y },
      landed: true, velocity: moonVelocity(0), angle };
    render(view, state, 0);
    const lander = disc.material.uniforms.lander!.value as THREE.Vector2;
    expect(lander.x).toBeCloseTo(x, 8);
    expect(lander.y).toBeCloseTo(y, 8);
    view.toggleMapMode();
    render(view, state, 0);
    expect(lander.length()).toBeGreaterThan(2);
    view.toggleMapMode();
  }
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
    render(view, {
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

test("火箭视角固定屏幕中心和可见长度，分级、开关预估、地图往返都不触发变焦", () => {
  const { sim, view, to, hold } = launch();
  const check = () => {
    const { state } = sim;
    render(view, state, state.elapsed);
    const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
    const middle = rocketVisualCenterY(state.currentStage);
    const center = rocket.localToWorld(new THREE.Vector3(0, middle, 0)).project(camera);
    const tip = rocket.localToWorld(new THREE.Vector3(0, rocketVisualCenterY(0) * 2, 0)).project(camera);
    expect(Math.hypot(center.x * 640, center.y * 360)).toBeLessThan(0.1);
    expect(Math.hypot(tip.x * 640, tip.y * 360)).toBeCloseTo(56, 2);
    return camera.top;
  };
  const initial = check();
  to(2000);
  hold("ArrowRight", 48);
  for (const h of [3000, 16_000, 35_000, 105_000, 150_000]) {
    to(h);
    const size = check();
    if (h === 35_000 || h === 105_000) {
      sim.activateStage();
      check();
      sim.activateStage();
    }
    view.toggleBurnPreview();
    expect(check()).toEqual(size);
    view.toggleMapMode();
    render(view, sim.state, 0);
    view.toggleMapMode();
    expect(check()).toEqual(size);
  }
  expect(camera.top).toBeGreaterThan(initial);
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
    render(view, sim.state, 0);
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
  render(view, sim.state, 0);
  const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
  const flame = rocket.children.find(o => o instanceof THREE.Mesh && o.children.length)!;
  expect(flame.scale.y).toBeCloseTo(1.1);
  view.dispose();
});

test("地图中当前月面遮住背后的轨迹，交会采用抵达时刻，离屏标注不占用火箭视角", () => {
  const { sim, view, to, hold } = launch();
  to(2000);
  hold("ArrowRight", 50);
  to(16_000);
  render(view, sim.state, 0);
  expect(view.mapMarker("ap")).toBeUndefined();
  view.toggleMapMode();
  render(view, sim.state, 0);
  expect(view.mapMarker("ap")).toBeDefined();
  const moon = world.children.find(o => o instanceof THREE.Mesh && o.geometry.type === "CircleGeometry"
    && Math.abs(o.geometry.parameters.radius - MOON.radius * 1e-5) < 0.001)!;
  for (const line of world.children.filter(o => o instanceof OrbitLine)) {
    expect(moon.position.z).toBeGreaterThan(line.position.z);
  }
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
  render(view, sim.state, 0);
  const marker = view.mapMarker("ap");
  expect(marker).toBeDefined();
  expect(Math.abs(marker?.labelOffset ?? 0)).toBeGreaterThan(90);
  for (let n = 0; n < 3000 && sim.state.altitude > 9_000; n++) sim.update(1 / 60);
  render(view, sim.state, 0);
  const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
  const nozzle = rocket.localToWorld(new THREE.Vector3());
  expect(Math.hypot(nozzle.x, nozzle.y)).toBeGreaterThan(EARTH.radius * 1e-5);
  view.dispose();
});

test.each([false, true])("离月返地的全弧与推力线逐点对应惯性系，不能在空中绕圈中断，地图 %s", map => {
  const { sim, view } = launch("patched");
  sim.enterFreeFlight();
  const state = { ...sim.state, ...lunarDeparture, altitude: 15_683_100, angle: Math.PI, ignited: true, throttle: 1 };
  if (map) view.toggleMapMode();
  view.toggleBurnPreview();
  const frame = forecasts.read(state, true);
  expect(frame.primary!.end).toBe("earth-impact");
  expect(frame.burn!.end).toBe("earth-impact");
  view.update(frame, 0);
  const lines = paths();
  expect(lines).toHaveLength(3);
  for (const [i, raw] of [frame.primary!.behind, frame.primary!.points, frame.burn!.points].entries()) {
    const line = lines[i]!;
    const end = line.at(-1)!;
    expect.soft(Math.hypot(end.x, end.y) / MAP_SCALE, `第 ${i} 条线终点半径（米）`).toBeCloseTo(EARTH.radius, -1);
    expect.soft(line.length).toBe(raw.length);
    let error = 0;
    for (const [j, p] of line.entries()) {
      error = Math.max(error, Math.hypot(p.x - raw[j]!.x * MAP_SCALE, p.y - raw[j]!.y * MAP_SCALE));
    }
    expect.soft(error * 360 / camera.top).toBeLessThan(0.01);
  }
  view.dispose();
});

test("验收不能把顶点连续但偏离真实返地弧线的预报判成正常", () => {
  const { sim, view, to } = launch();
  to(16_000);
  view.toggleBurnPreview();
  const frame = forecasts.read(sim.state, true);
  view.update(frame, 0);
  const lines = world.children.filter((o): o is OrbitLine => o instanceof OrbitLine && o.visible);
  for (const [i, path] of [frame.primary!.behind, frame.primary!.points, frame.burn!.points].entries()) {
    const shifted = path.map((p, j) => ({ x: p.x + (j === 5 ? 1000 : 0), y: p.y }));
    lines[i]!.project(shifted);
    expect.soft(view.inspectFrame(sim.state).missing).toBe(true);
    lines[i]!.project(path);
    expect(view.inspectFrame(sim.state).missing).toBe(false);
  }
  view.dispose();
});

test("三级满推力掠月穿出进近窗口，每帧两条预测线都保持平滑，火箭居中", { timeout: 30_000 }, () => {
  const { sim, view } = launch();
  sim.enterFreeFlight();
  const position = { x: 7_484_902.909931, y: 18_545_733.446507 };
  const velocity = { x: 23_483.851679, y: 25_925.067219 };
  sim.state = {
    ...sim.state, position, velocity, angle: Math.atan2(velocity.y, velocity.x),
    altitude: Math.hypot(position.x, position.y) - EARTH.radius, orbit: orbitalElements({ position, velocity })
  };
  sim.ignite();
  sim.timeScale = 16;
  view.toggleBurnPreview();
  let lastHeading = 0, maxTurn = 0;
  for (let i = 0; i < 720; i++) {
    sim.update(1 / 60);
    render(view, sim.state, i / 60);
    const lines = world.children.filter((o): o is OrbitLine => o instanceof OrbitLine && o.visible);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines.slice(-2)) {
      const start = line.geometry.getAttribute("instanceStart");
      const end = line.geometry.getAttribute("instanceEnd");
      let heading: number | undefined;
      for (let k = 0; k < line.geometry.instanceCount; k++) {
        const dx = end.getX(k) - start.getX(k), dy = end.getY(k) - start.getY(k);
        if (Math.hypot(dx, dy) < 0.005) continue;
        const angle = Math.atan2(dy, dx);
        if (heading !== undefined) maxTurn = Math.max(maxTurn, Math.abs(Math.sin(angle - heading)));
        if (heading === undefined && line === lines.at(-2)) {
          if (lastHeading) maxTurn = Math.max(maxTurn, Math.abs(Math.sin(angle - lastHeading)));
          lastHeading = angle;
        }
        heading = angle;
      }
    }
    const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
    const mid = rocket.localToWorld(new THREE.Vector3(0, rocketVisualCenterY(2), 0)).project(camera);
    expect(Math.hypot(mid.x, mid.y)).toBeLessThan(1e-6);
  }
  expect(maxTurn).toBeLessThan(0.005);
  expect(sim.state.crashed).toBe(false);
  const moon = moonPosition(sim.state.elapsed);
  expect(Math.hypot(sim.state.position.x - moon.x, sim.state.position.y - moon.y)).toBeGreaterThan(6_000_000);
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
  render(view, sim.state, sim.state.elapsed);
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
    render(view, sim.state, sim.state.elapsed);
    const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
    const center = rocket.localToWorld(new THREE.Vector3(0, rocketVisualCenterY(sim.state.currentStage), 0));
    const start = paths()[0]![0]!;
    expect(Math.hypot(start.x - center.x, start.y - center.y) * 360 / camera.top).toBeLessThan(0.1);
  }
  view.dispose();
});

test.each([["patched", false], ["patched", true], ["perturbed", false], ["perturbed", true]] as const)(
  "%s 发射至着陆每一帧检查火箭中心、箭长、地图取景与轨迹连续性，推力预估 %s", { timeout: 120_000 }, (model, preview) => {
  const { view, sim } = launch(model);
  const map = new FlightScene({} as HTMLCanvasElement, config);
  map.toggleMapMode();
  if (preview) {
    view.toggleBurnPreview();
    map.toggleBurnPreview();
  }
  sim.restart();
  sim.controls.autopilot = true;
  let frames = 0, maxCenter = 0, maxLengthError = 0, maxBounds = 0, maxZoom = 0, maxBend = 0;
  let previousHeight = 0, lastDirection = 0, worstFrame = 0, missing = 0;
  while (frames < 18_000 && !sim.state.landed && !sim.state.crashed) {
    sim.update(1 / 60);
    const state = sim.state;
    if (state.orbit.stable && !sim.mission.freeFlight) sim.mission.unlockFreeFlight();
    render(view, state, ++frames / 60);
    const rocket = world.children.find(o => o instanceof THREE.Group && o.children.some(c => c instanceof THREE.Group))!;
    const mid = rocket.localToWorld(new THREE.Vector3(0, rocketVisualCenterY(state.currentStage), 0)).project(camera);
    const tip = rocket.localToWorld(new THREE.Vector3(0, rocketVisualCenterY(0) * 2, 0)).project(camera);
    maxCenter = Math.max(maxCenter, Math.hypot(mid.x * 640, mid.y * 360));
    maxLengthError = Math.max(maxLengthError, Math.abs(Math.hypot(tip.x * 640, tip.y * 360) - 56));
    render(map, state, frames / 60);
    if (state.altitude <= 0 || state.landed) continue;
    const lines = world.children.filter((o): o is OrbitLine => o instanceof OrbitLine && o.visible);
    if (!lines.length) missing++;
    for (const line of lines) {
      const end = line.geometry.getAttribute("instanceEnd");
      // 相机和顶点必须在同一个坐标系中量取距离，包含线对象的世界变换。
      const localCamera = line.worldToLocal(camera.position.clone());
      for (let i = 0; i < line.geometry.instanceCount; i++) {
        maxBounds = Math.max(maxBounds, Math.abs(end.getX(i) - localCamera.x) / camera.right,
          Math.abs(end.getY(i) - localCamera.y) / camera.top);
      }
    }
    const zoom = previousHeight ? Math.abs(Math.log(camera.top / previousHeight)) : 0;
    if (zoom > maxZoom) { maxZoom = zoom; worstFrame = frames; }
    previousHeight = camera.top;
    const path = lines.at(preview && state.ignited && state.throttle > 0 ? -2 : -1);
    if (!path) missing++;
    if (path && state.altitude > 1000) {
      const end = path.geometry.getAttribute("instanceEnd");
      const k = Math.min(2, path.geometry.instanceCount - 1);
      const localCamera = path.worldToLocal(camera.position.clone());
      const dx = end.getX(k) - localCamera.x, dy = end.getY(k) - localCamera.y;
      if (Math.hypot(dx, dy) > 0.001) {
        const direction = Math.atan2(dy, dx);
        if (lastDirection) maxBend = Math.max(maxBend, Math.abs(Math.atan2(
          Math.sin(direction - lastDirection), Math.cos(direction - lastDirection))));
        lastDirection = direction;
      }
    }
  }
  console.log({ frames, maxCenter, maxLengthError, maxBounds, maxZoom, worstFrame, maxBend, missing });
  expect(sim.state.landed).toBe(true);
  expect(maxCenter).toBeLessThan(0.1);
  expect(maxLengthError).toBeLessThan(0.05);
  expect(missing).toBe(0);
  expect(maxBounds).toBeLessThan(1);
  expect(maxZoom, `第 ${worstFrame} 帧地图突变`).toBeLessThan(0.05);
  expect(maxBend).toBeLessThan(0.06);
  map.dispose();
  view.dispose();
});

test("火箭视角中点火和分级不重画另一条主轨迹，推力预估独立开关", () => {
  const { sim, view, to, hold } = launch();
  to(2500);
  hold("ArrowRight", 55);
  to(35_000);
  render(view, sim.state, 0);
  const primary = paths();
  view.toggleBurnPreview();
  render(view, sim.state, 1);
  expect(paths()).toHaveLength(3);
  expect(paths().slice(0, 2)).toEqual(primary);
  sim.activateStage();
  render(view, sim.state, 2);
  expect(paths()).toEqual(primary);
  sim.activateStage();
  render(view, sim.state, 3);
  expect(paths()).toHaveLength(3);
  expect(paths().slice(0, 2)).toEqual(primary);
  view.dispose();
});

test("切换地图和火箭视角不改变预报事件，掠月、撞月与远端延伸分别标示", () => {
  const { sim, view } = launch();
  for (const s of [returning, escaping, lunarImpact]) {
    const state = { ...sim.state, ...s, altitude: Math.hypot(s.position.x, s.position.y) - EARTH.radius };
    for (const map of [false, true]) {
      if (view.mapMode !== map) view.toggleMapMode();
      render(view, state, 0);
      const path = view.forecast!;
      const text = trajectoryLabel(path.end, state.orbit.apoapsis);
      const label = approachLabel(path.approach!);
      if (s === lunarImpact) {
        expect(label).toContain("触月");
        expect(text).toContain("月面");
      } else {
        expect(label).toMatch(/掠月.*3[0-9]{3} km/);
        expect(text).toContain(s === escaping ? "延伸" : "地表");
      }
      expect(!!view.extensionMarker).toBe(map && s === escaping);
    }
  }
  expect(trajectoryLabel("time", 12)).toContain("时限");
  expect(trajectoryLabel("budget", 12)).toContain("步数");
  view.dispose();
});

test("反复销毁场景时，共用材质、几何和方向光阴影只释放一次", () => {
  const { view, sim } = launch();
  render(view, sim.state, 0);
  const resources = new Set<{ dispose(): void }>();
  world.traverse(object => {
    if (object instanceof THREE.DirectionalLight) resources.add(object.shadow);
    if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line) {
      resources.add(object.geometry);
      for (const m of [object.material].flat()) resources.add(m);
    }
  });
  expect(resources.size).toBeGreaterThan(10);
  const checks = [...resources].map(r => vi.spyOn(r, "dispose"));
  view.dispose();
  view.dispose();
  for (const check of checks) expect(check).toHaveBeenCalledTimes(1);
});

test("验收接口读出真实绘制帧并能识别过时的状态、箭体长度和地图边界", () => {
  const { view, sim, to } = launch();
  to(5000);
  render(view, sim.state, 10);
  const first = view.inspectFrame(sim.state);
  expect(first.frame).toBe(1);
  expect(first.stale).toBe(false);
  expect(first.missing).toBe(false);
  expect(first.centerError).toBeLessThan(0.01);
  expect(first.lengthError).toBeLessThan(0.01);
  sim.update(1 / 60);
  expect(view.inspectFrame(sim.state).stale).toBe(true);
  view.toggleMapMode();
  render(view, sim.state, 11);
  const map = view.inspectFrame(sim.state);
  expect(map.mapExtent).toBeGreaterThan(0);
  expect(map.mapExtent).toBeLessThan(1);
  view.dispose();
});

test("贴近月面时两种视角的线段缓冲都保留亚米位移，首尾点与投影相符", () => {
  const { view, sim } = launch();
  sim.enterFreeFlight();
  const elapsed = 9400;
  const center = moonPosition(elapsed);
  const v = moonVelocity(elapsed);
  const axis = { x: -0.8, y: 0.6 };
  for (const map of [false, true]) {
    if (map) view.toggleMapMode();
    let maxError = 0;
    for (let frame = 0; frame < 120; frame++) {
      const r = MOON.radius + 6 - frame / 20;
      const position = { x: center.x + r * axis.x, y: center.y + r * axis.y };
      const velocity = { x: v.x - 3 * axis.x, y: v.y - 3 * axis.y };
      const state = { ...sim.state, elapsed, position, velocity, angle: Math.atan2(axis.y, axis.x),
        altitude: Math.hypot(position.x, position.y) - EARTH.radius, orbit: orbitalElements({ position, velocity }) };
      render(view, state, frame / 60);
      const points = paths()[0]!;
      const impact = view.forecast!.approach!.sample;
      const moon = moonPosition(impact.elapsed);
      const end = { x: center.x + impact.position.x - moon.x, y: center.y + impact.position.y - moon.y };
      for (const [actual, expected] of [[points[0]!, position], [points.at(-1)!, end]] as const) {
        maxError = Math.max(maxError, Math.hypot(actual.x - expected.x * 1e-5, actual.y - expected.y * 1e-5) * 360 / camera.top);
      }
    }
    expect.soft(maxError, map ? "地图" : "火箭视角").toBeLessThan(0.01);
  }
  view.dispose();
});

test("逐帧检查从实际顶点识别断裂、局部缺段和预估线意外隐藏", () => {
  const { sim, view, to } = launch();
  to(16_000);
  view.toggleBurnPreview();
  render(view, sim.state, 0);
  const lines = world.children.filter((o): o is OrbitLine => o instanceof OrbitLine && o.visible);
  expect(lines.length).toBe(3);
  expect(view.inspectFrame(sim.state).pathError).toBeLessThan(0.01);
  const main = lines[1]!;
  const start = main.geometry.getAttribute("instanceStart");
  const before = start.getX(3);
  start.setX(3, before + 1);
  expect(view.inspectFrame(sim.state).missing).toBe(true);
  start.setX(3, before);
  expect(view.inspectFrame(sim.state).missing).toBe(false);
  lines[0]!.geometry.instanceCount--;
  expect(view.inspectFrame(sim.state).missing).toBe(true);
  lines[0]!.geometry.instanceCount++;
  lines[2]!.visible = false;
  expect(view.inspectFrame(sim.state).missing).toBe(true);
  view.dispose();
});
