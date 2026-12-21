import * as THREE from "three";
import { buildLaunchSite } from "./launchSite";
import type { FlightState, RocketConfig, Vector2 } from "../simulation/types";
import { MOON, moonPosition } from "../simulation/physics";
import type { SceneFrame } from "../game/prediction";
import { trajectoryFrame } from "./trajectory";
import type { Trajectory } from "../simulation/transfer";
import {
  EARTH_RADIUS, MAP_SCALE, STAGE_HEIGHTS, STAGE_GAP, flameMountY, launchSiteOpacity, mapApsides,
  mapArrowScale, mapHeight, rocketPose, rocketVisualCenterY, stageBottomY
} from "./framing";
import { launchCameraCenterY, MOON_VISUAL_RADIUS, projectScenePoint } from "./projection";
import { OrbitLine, TrailGeometry } from "./lines";

export { predictionTiming } from "../game/prediction";
export * from "./projection";
export * from "./framing";
export * from "./lines";

export function generateStarPositions(): number[] {
  const positions: number[] = [];
  for (let index = 0; index < 700; index += 1) {
    const radius = 70 + Math.random() * 170;
    const angle = Math.random() * Math.PI * 2;
    positions.push(Math.cos(angle) * radius, Math.sin(angle) * radius, -18 - Math.random() * 12);
  }
  // 外层星群覆盖地月全局视野，密度足够避免深空无星
  for (let index = 0; index < 1_600; index += 1) {
    const radius = 240 + Math.random() * 2_760;
    const angle = Math.random() * Math.PI * 2;
    positions.push(Math.cos(angle) * radius, Math.sin(angle) * radius, -18 - Math.random() * 12);
  }
  return positions;
}

export function stageVisibility(stageCount: number, currentStage: number): boolean[] {
  return Array.from({ length: stageCount }, (_, index) => index >= currentStage);
}

export class FlightScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly rocket = new THREE.Group();
  private readonly flame: THREE.Mesh;
  private readonly mapArrow: THREE.Mesh;
  private readonly launchSite = new THREE.Group();
  private readonly launchMaterials: THREE.Material[] = [];
  private readonly trailGeometry = new TrailGeometry();
  private readonly trail: THREE.Line;
  private readonly incoming = new OrbitLine(0xb9cedc, 0.8);
  private readonly prediction = new OrbitLine(0x91f6ed, 0.96);
  private readonly burnLine = new OrbitLine(0xffb65c, 0.95);
  private readonly referenceArcs = new THREE.Group();
  private moonOrbit!: THREE.Line;
  private readonly encounter = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(Array.from({ length: 96 }, (_, i) => {
      const angle = Math.PI * 2 * i / 96;
      return new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
    })),
    new THREE.LineBasicMaterial({ color: 0xd3eeff, transparent: true, opacity: 0.8, depthTest: false })
  );
  private apsides: ReturnType<typeof mapApsides> = { ap: undefined, pe: undefined };
  private readonly stageMeshes: THREE.Object3D[] = [];
  private lastTrailSample = -1;
  private moon!: THREE.Mesh;
  private earth!: THREE.Mesh;
  private stars!: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly earthDisc = new THREE.Mesh(
    new THREE.CircleGeometry(EARTH_RADIUS, 8192), new THREE.MeshBasicMaterial({ color: 0x629ef2 })
  );
  private readonly moonDisc = new THREE.Mesh(
    new THREE.CircleGeometry(MOON.radius * MAP_SCALE, 4096), new THREE.MeshBasicMaterial({ color: 0xc9c3b7 })
  );
  private disposed = false;
  private lastStage = 0;
  private viewHeight = 18;
  private cameraCenter = new THREE.Vector2(0, launchCameraCenterY());
  private renderedFrame?: SceneFrame;
  get forecast() { return this.renderedFrame?.primary; }
  private extension?: { tip: THREE.Vector3; direction: number };
  private lastRenderTime = 0;
  private readonly displayedPrediction: THREE.Vector3[] = [];
  mapMode = false;
  burnPreview = false;

  constructor(canvas: HTMLCanvasElement, config: RocketConfig) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x101c32, 0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 500);
    this.camera.position.set(0, 0, 150);
    this.camera.lookAt(0, 0, 0);

    this.scene.add(new THREE.HemisphereLight(0xfff6ed, 0x607ead, 1.65));
    const sun = new THREE.DirectionalLight(0xffebce, 2.8);
    sun.position.set(-45, 75, 90);
    sun.castShadow = true;
    this.scene.add(sun);

    this.createStars();
    this.createEarth();
    this.createMoon();
    // 高倍率近景下用精确圆周填补多面体轮廓与球面间的缝隙。
    this.earthDisc.position.z = -7;
    this.scene.add(this.earthDisc, this.moonDisc);
    this.encounter.visible = false;
    this.scene.add(this.encounter);
    buildLaunchSite(this.launchSite, this.launchMaterials);
    this.launchSite.position.y = EARTH_RADIUS;
    this.scene.add(this.launchSite);
    this.createRocket(config);
    this.scene.add(this.rocket);

    this.flame = this.createFlame();
    this.rocket.add(this.flame);
    this.mapArrow = this.createMapArrow();
    this.scene.add(this.mapArrow);
    this.trail = new THREE.Line(this.trailGeometry, new THREE.LineBasicMaterial({ color: 0xf2c66d, transparent: true, opacity: 0.45 }));
    this.trail.position.z = -1;
    this.scene.add(this.trail);
    this.prediction.position.z = 0.2;
    this.burnLine.position.z = 0.1;
    this.scene.add(this.incoming, this.prediction, this.burnLine);
    this.resize();
  }

  private createMapArrow(): THREE.Mesh {
    const shape = new THREE.Shape();
    shape.moveTo(0, 3);
    shape.lineTo(-1.5, -1.5);
    shape.lineTo(0, -0.8);
    shape.lineTo(1.5, -1.5);
    shape.closePath();
    const geometry = new THREE.ShapeGeometry(shape);
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.z = 2.5;
    mesh.visible = false;
    return mesh;
  }

  private createStars(): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(generateStarPositions(), 3));
    // 正交相机下用固定像素尺寸，避免深空大视野时星星小到不可见
    this.stars = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: 0xe6efff, size: 1.45, sizeAttenuation: false, transparent: true, opacity: 0.42
    }));
    this.scene.add(this.stars);
  }

  private planetGeometry(radius: number, lunar: boolean): THREE.IcosahedronGeometry {
    const geometry = new THREE.IcosahedronGeometry(radius, lunar ? 18 : 11);
    const vertices = geometry.getAttribute("position");
    const colors = new THREE.Float32BufferAttribute(new Float32Array(vertices.count * 3), 3);
    const color = new THREE.Color();
    for (let i = 0; i < vertices.count; i += 3) {
      const x = vertices.getX(i) / radius;
      const y = vertices.getY(i) / radius;
      const z = vertices.getZ(i) / radius;
      const terrain = Math.sin(9 * x + 3 * y) + Math.cos(12 * y - 2 * z) + 0.45 * Math.sin(18 * (x + z));
      if (lunar) {
        const basins = Math.sin(7 * x + 4 * y + 2 * Math.sin(5 * y)) + Math.cos(9 * y - 3 * z + 2 * x)
          + 0.6 * Math.sin(13 * z - 7 * x) + 0.22 * Math.cos(29 * x + 19 * y);
        color.set(basins > 1.32 ? 0xa19da5 : basins > 0.85 ? 0xbbb4b2 : 0xd8d0c3);
      } else {
        color.set(terrain > 1.15 ? 0x77ab94 : terrain > 0.7 ? 0x99c6a6 : terrain > 0.45 ? 0x57a6b4 : 0x377b9c);
      }
      for (let j = 0; j < 3; j++) colors.setXYZ(i + j, color.r, color.g, color.b);
    }
    geometry.setAttribute("color", colors);
    return geometry;
  }

  private createMoon(): void {
    this.moon = new THREE.Mesh(
      this.planetGeometry(MOON_VISUAL_RADIUS, true),
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 })
    );
    this.moon.position.z = -2.5;
    this.scene.add(this.moon);

    const orbitRadius = MOON.orbitRadius * MAP_SCALE;
    const points = Array.from({ length: 193 }, (_, index) => {
      const angle = index / 192 * Math.PI * 2;
      return new THREE.Vector3(Math.cos(angle) * orbitRadius, Math.sin(angle) * orbitRadius, -2.6);
    });
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({ color: 0xa9c9c7, transparent: true, opacity: 0.09 });
    this.moonOrbit = new THREE.Line(geometry, material);
    this.scene.add(this.moonOrbit);
  }

  private createEarth(): void {
    this.earth = new THREE.Mesh(
      this.planetGeometry(EARTH_RADIUS, false),
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92 })
    );
    this.earth.receiveShadow = true;
    this.earth.position.z = -3;
    this.scene.add(this.earth);

    // 近景下大气外缘可能横跨整个屏幕，沿高度淡出以免被误认成地平线。
    const ring = new THREE.RingGeometry(EARTH_RADIUS, EARTH_RADIUS + 0.5, 2048, 6);
    const radii = ring.getAttribute("position");
    const tint = new THREE.Float32BufferAttribute(new Float32Array(radii.count * 4), 4);
    for (let i = 0; i < radii.count; i++) {
      const t = (Math.hypot(radii.getX(i), radii.getY(i)) - EARTH_RADIUS) / 0.5;
      tint.setXYZW(i, 0.22, 0.76, 0.88, 0.5 * (1 - t) ** 3);
    }
    ring.setAttribute("color", tint);
    const atmosphere = new THREE.Mesh(ring,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    atmosphere.position.z = -3.2;
    this.referenceArcs.add(atmosphere);
    this.scene.add(this.referenceArcs);

    [8_000, 35_000, 80_000, 150_000].forEach((altitude) => {
      const radius = EARTH_RADIUS + altitude * MAP_SCALE;
      const points = Array.from({ length: 1025 }, (_, index) => {
        const angle = index / 1024 * Math.PI * 2;
        return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, -1.5);
      });
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const material = new THREE.LineBasicMaterial({ color: 0xa9c9c7, transparent: true, opacity: 0.09 });
      this.referenceArcs.add(new THREE.Line(geometry, material));
    });

  }

  private createRocket(config: RocketConfig): void {
    let y = 0;
    const heights = STAGE_HEIGHTS;
    const graphite = new THREE.MeshStandardMaterial({ color: 0x324458, flatShading: true });
    const ivory = new THREE.MeshStandardMaterial({ color: 0xfff7e2, flatShading: true });
    const accent = new THREE.MeshStandardMaterial({ color: 0xf06a49, flatShading: true });
    config.stages.forEach((stage, index) => {
      const height = heights[index] ?? 1.5;
      const radius = 0.56 - index * 0.07;
      const group = new THREE.Group();
      group.position.y = y;
      const section = (base: number, length: number, bottom: number, top: number, material: THREE.Material) => {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, length, 10), material);
        mesh.position.y = base + length / 2;
        group.add(mesh);
      };
      const paint = new THREE.MeshStandardMaterial({ color: stage.color, flatShading: true });
      section(0, 0.25, radius * 0.76, radius * 0.48, graphite);
      section(0.21, 0.19, radius * 0.73, radius, ivory);
      section(0.4, height - 0.55, radius, radius, paint);
      section(height - 0.15, 0.15, radius, radius, index === 1 ? accent : ivory);
      section(height, STAGE_GAP, radius, radius - 0.06, graphite);
      if (index === 0) {
        section(1.78, 0.15, radius + 0.01, radius + 0.01, ivory);
        for (const side of [-1, 1]) {
          const fin = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.05, 4), accent);
          fin.position.set(side * 0.67, 0.63, 0);
          fin.rotation.z = side * 0.35;
          group.add(fin);
        }
      } else if (index === 2) {
        const rim = new THREE.Mesh(new THREE.CircleGeometry(0.24, 12), ivory);
        const glass = new THREE.Mesh(new THREE.CircleGeometry(0.17, 12), graphite);
        rim.position.set(0, 1, radius);
        glass.position.set(0, 1, radius + 0.02);
        group.add(rim, glass);
      }
      this.rocket.add(group);
      this.stageMeshes.push(group);
      y += height + STAGE_GAP;
    });
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.43, 1.25, 10), ivory);
    nose.position.y = y + 0.58;
    nose.castShadow = true;
    this.rocket.add(nose);
  }

  private createFlame(): THREE.Mesh {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 2.4, 7),
      new THREE.MeshBasicMaterial({ color: 0xff9150, transparent: true, opacity: 0.88 })
    );
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.6, 7), new THREE.MeshBasicMaterial({ color: 0xffefab }));
    core.position.set(0, -0.4, 0.24);
    flame.add(core);
    flame.position.y = -1.2;
    flame.rotation.z = Math.PI;
    flame.visible = false;
    return flame;
  }

  update(input: SceneFrame, elapsed: number, preview = false): void {
    const { state, primary, burn } = input;
    const anchor = projectScenePoint(state.position, state.elapsed, true);
    const { x, y } = anchor;
    const moonVisual = projectScenePoint(moonPosition(state.elapsed), state.elapsed, true);
    this.earth.visible = this.moon.visible = !this.mapMode;
    this.earthDisc.material.color.setHex(this.mapMode ? 0x629ef2 : 0x385c6d);
    this.moonDisc.material.color.setHex(this.mapMode ? 0xc9c3b7 : 0xbfb8ae);
    // 当前月球遮住其后的地心轨迹。真正的交会点由未来月球轮廓标出。
    this.moonDisc.position.set(moonVisual.x, moonVisual.y, 0.45);
    this.moon.scale.setScalar(MOON.radius * MAP_SCALE / MOON_VISUAL_RADIUS);
    this.moon.position.set(moonVisual.x, moonVisual.y, -2.5);
    this.stars.material.opacity = this.mapMode ? 0.12 : 0.42;
    this.referenceArcs.visible = !this.mapMode && this.viewHeight < 60;
    this.flame.visible = state.ignited && state.throttle > 0 && !state.crashed;
    this.flame.scale.y = 0.35 + state.throttle * (0.75 + Math.sin(elapsed * 36) * 0.08);
    this.flame.scale.x = 1 - state.currentStage * 0.15;
    const siteOpacity = launchSiteOpacity(state.altitude);
    const sky = 1 - THREE.MathUtils.smoothstep(state.altitude, 0, 18_000);
    this.renderer.domElement.style.setProperty("--sky", String(this.mapMode ? 0 : sky));
    this.launchSite.visible = !this.mapMode && siteOpacity > 0;
    this.launchMaterials.forEach((material) => { material.opacity = siteOpacity; });

    if (state.currentStage !== this.lastStage) {
      if (state.currentStage < this.lastStage) this.resetFlightVisuals();
      stageVisibility(this.stageMeshes.length, state.currentStage).forEach((visible, index) => {
        const stage = this.stageMeshes[index];
        if (stage) stage.visible = visible;
      });
      this.lastStage = state.currentStage;
    }

    this.trail.visible = !state.landed && !this.mapMode;
    const sample = Math.floor(elapsed * 30);
    if (this.trail.visible && state.altitude > 50 && sample !== this.lastTrailSample) {
      this.lastTrailSample = sample;
      this.trailGeometry.append(x, y, this.viewHeight * 0.002);
    }

    if (!primary) {
      this.prediction.visible = this.incoming.visible = this.encounter.visible = this.burnLine.visible = false;
      this.apsides = { ap: undefined, pe: undefined };
      this.displayedPrediction.length = 0;
      this.extension = undefined;
    } else if (state !== this.renderedFrame?.state || this.forecast !== primary || this.renderedFrame.burn !== burn) {
      const frame = trajectoryFrame(state, primary);
      const arrival = primary.approach && frame.epoch(primary.approach.sample.elapsed);
      const forward = frame.forward;
      const behind = frame.backward(primary.behind);
      this.apsides = mapApsides(forward.concat(behind), state.orbit);
      this.prediction.material.color.setHex(this.mapMode ? 0xabbccd : 0x91f6ed);
      this.prediction.material.opacity = this.mapMode ? 0.7 : 0.96;
      this.incoming.material.color.copy(this.prediction.material.color);
      this.incoming.material.opacity = this.mapMode ? 0.7 : 0.78;
      this.displayedPrediction.length = 0;
      this.displayedPrediction.push(...this.prediction.project(forward));
      this.extension = undefined;
      if (["range", "time", "budget"].includes(primary.end) && this.displayedPrediction.length > 1) {
        const tip = this.displayedPrediction.at(-1)!, previous = this.displayedPrediction.at(-2)!;
        this.extension = { tip, direction: Math.atan2(previous.y - tip.y, tip.x - previous.x) };
      }
      this.displayedPrediction.push(...this.incoming.project(behind));
      const powered = burn && frame.follow ? trajectoryFrame(state, burn, frame.follow).forward : burn?.points;
      this.displayedPrediction.push(...this.burnLine.project(powered ?? []));

      this.encounter.visible = arrival !== undefined && arrival - state.elapsed > 1;
      if (arrival !== undefined) {
        const future = projectScenePoint(moonPosition(arrival), arrival, true);
        const radius = MOON.radius * MAP_SCALE;
        this.encounter.position.copy(future);
        this.encounter.scale.setScalar(radius);
      }
    }
    const previous = this.renderedFrame?.state;
    const delta = THREE.MathUtils.clamp(elapsed - this.lastRenderTime, 0, 0.1);
    this.lastRenderTime = elapsed;
    this.renderedFrame = input;

    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    const aspect = width / Math.max(1, height);
    if (this.mapMode) {
      this.viewHeight = mapHeight(state, anchor, this.displayedPrediction, width, height, previous, this.viewHeight, delta);
      this.cameraCenter.set(anchor.x, anchor.y);
      this.rocket.visible = false;
      const arrowScale = mapArrowScale(this.viewHeight);
      this.mapArrow.scale.setScalar(arrowScale);
      this.mapArrow.position.set(anchor.x, anchor.y, 2.5);
      this.mapArrow.rotation.z = state.angle - Math.PI / 2;
      this.mapArrow.visible = true;
    } else {
      const pose = rocketPose(state, anchor, moonVisual, height);
      const { padUnit, scale } = pose;
      this.viewHeight = pose.viewHeight;
      this.launchSite.scale.set(padUnit, padUnit, 0.03);
      this.flame.scale.y = Math.min(this.flame.scale.y, pose.maxFlame);
      this.flame.position.y = flameMountY(STAGE_HEIGHTS, state.currentStage, this.flame.scale.y);
      this.cameraCenter.set(pose.x, pose.y);
      this.rocket.position.set(pose.originX, pose.originY, 2.1);
      this.rocket.rotation.z = state.angle - Math.PI / 2;
      this.rocket.scale.set(scale, scale, THREE.MathUtils.clamp(scale, 0.02, 12));
      if (preview) this.cameraCenter.x -= 0.2 * this.viewHeight * aspect;
      this.rocket.visible = true;
      this.mapArrow.visible = false;
    }
    this.updateCameraBounds();
    this.renderer.render(this.scene, this.camera);
  }

  resize = (): void => {
    const canvas = this.renderer.domElement;
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    this.renderer.setSize(width, height, false);
    this.updateCameraBounds();
  };

  toggleMapMode(): void {
    this.mapMode = !this.mapMode;
    this.renderedFrame = undefined;
    this.lastTrailSample = -1;
    this.trailGeometry.reset();
  }

  toggleBurnPreview(): void {
    this.burnPreview = !this.burnPreview;
    this.renderedFrame = undefined;
  }

  private labelVisible(x: number, y: number): boolean {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    const side = width < 1360 ? 278 : 386;
    return x >= side - 1 && x <= width - side + 1 && y >= 134 && y <= height - 56;
  }

  get extensionMarker() {
    if (!this.mapMode || !this.extension) return;
    const { tip, direction } = this.extension;
    const canvas = this.renderer.domElement;
    const scale = canvas.clientHeight / this.viewHeight;
    return {
      x: canvas.clientWidth / 2 + (tip.x - this.cameraCenter.x) * scale,
      y: canvas.clientHeight / 2 - (tip.y - this.cameraCenter.y) * scale,
      direction
    };
  }

  get encounterMarker(): Vector2 | undefined {
    if (!this.encounter.visible) return;
    const canvas = this.renderer.domElement;
    const scale = canvas.clientHeight / this.viewHeight;
    const x = canvas.clientWidth / 2 + (this.encounter.position.x - this.cameraCenter.x) * scale;
    const y = canvas.clientHeight / 2 - (this.encounter.position.y - this.cameraCenter.y - this.encounter.scale.x) * scale;
    if (this.labelVisible(x, y)) return { x, y };
  }

  mapMarker(key: "ap" | "pe"): (Vector2 & { labelOffset: number }) | undefined {
    const point = this.apsides[key];
    const state = this.renderedFrame?.state;
    if (!point || !state) return;
    const canvas = this.renderer.domElement;
    const scale = canvas.clientHeight / this.viewHeight;
    const x = canvas.clientWidth / 2 + (point.x * MAP_SCALE - this.cameraCenter.x) * scale;
    const y = canvas.clientHeight / 2 - (point.y * MAP_SCALE - this.cameraCenter.y) * scale;
    if (!this.labelVisible(x, y)) return;
    // 锚点保留在真实拱点，仅移动文字，避免飞船经过时把箭身盖住。
    const dx = (point.x - state.position.x) * MAP_SCALE * scale;
    const dy = (state.position.y - point.y) * MAP_SCALE * scale;
    const half = this.mapMode ? 10 : (rocketVisualCenterY(state.currentStage) - stageBottomY(state.currentStage))
      * this.rocket.scale.x * scale;
    const overlap = Math.abs(dx) < 65 + half * Math.abs(Math.cos(state.angle))
      && Math.abs(dy + (y <= canvas.clientHeight / 2 ? -28 : 28)) < 18 + half * Math.abs(Math.sin(state.angle));
    const margin = canvas.clientWidth < 1360 ? 320 : 410;
    const shift = overlap ? Math.sign(dx || 1) * (74 + half * Math.abs(Math.cos(state.angle))) : 0;
    let labelX = x + shift;
    if (overlap && (labelX < margin || labelX > canvas.clientWidth - margin)) labelX = x - shift;
    return { x, y, labelOffset: THREE.MathUtils.clamp(labelX, margin, canvas.clientWidth - margin) - x };
  }

  resetFlightVisuals(): void {
    this.lastTrailSample = -1;
    this.trailGeometry.reset();
    this.displayedPrediction.length = 0;
    this.renderedFrame = undefined;
    this.extension = undefined;
    this.lastStage = 0;
    this.stageMeshes.forEach((stage) => { stage.visible = true; });
    this.mapArrow.visible = false;
  }

  private updateCameraBounds(): void {
    const aspect = this.renderer.domElement.clientWidth / Math.max(1, this.renderer.domElement.clientHeight);
    const halfHeight = this.viewHeight / 2;
    this.camera.left = -halfHeight * aspect;
    this.camera.right = halfHeight * aspect;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.position.x = this.cameraCenter.x;
    this.camera.position.y = this.cameraCenter.y;
    this.camera.updateProjectionMatrix();
  }

  /** 仅在本机逐帧验收时读取渲染结果，正常绘制不扫描轨迹。 */
  inspectFrame(state: FlightState) {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    let centerError = 0, lengthError = 0, mapExtent = 0;
    if (this.mapMode) {
      for (const point of this.displayedPrediction) {
        mapExtent = Math.max(mapExtent, Math.abs(point.x - this.camera.position.x) / this.camera.right,
          Math.abs(point.y - this.camera.position.y) / this.camera.top);
      }
    } else {
      const project = (y: number) => this.rocket.localToWorld(new THREE.Vector3(0, y, 0)).project(this.camera);
      const center = project(rocketVisualCenterY(state.currentStage));
      const nose = project(2 * rocketVisualCenterY(0));
      const nozzle = project(stageBottomY(state.currentStage));
      centerError = Math.hypot(center.x * width, center.y * height) / 2;
      lengthError = Math.abs(Math.hypot((nose.x - nozzle.x) * width, (nose.y - nozzle.y) * height) / 2 - 112);
    }
    const active = state.altitude > 0 && !state.landed && !state.crashed;
    const inertial = (path?: Trajectory) => path?.end === "earth-impact" || path?.end === "closed" || path?.end === "range";
    const primary = this.forecast, burn = this.renderedFrame?.burn;
    const error = active ? Math.max(
      this.prediction.inspectPath(this.camera, inertial(primary) ? primary?.points : undefined),
      this.incoming.inspectPath(this.camera, inertial(primary) ? primary?.behind : undefined),
      this.burnLine.inspectPath(this.camera, inertial(burn) ? burn?.points : undefined)
    ) : 0;
    const { render, memory } = this.renderer.info;
    return {
      frame: render.frame, geometries: memory.geometries,
      loss: this.renderer.getContext().isContextLost() || render.triangles === 0,
      stale: state !== this.renderedFrame?.state,
      missing: active && (!this.prediction.visible || !Number.isFinite(error)),
      pathError: Number.isFinite(error) ? error * height / this.viewHeight : 0,
      centerError, lengthError, mapExtent
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const resources = new Set<{ dispose(): void }>();
    this.scene.traverse(object => {
      if (object instanceof THREE.DirectionalLight) resources.add(object.shadow);
      if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line) {
        resources.add(object.geometry);
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) resources.add(material);
      }
    });
    for (const resource of resources) resource.dispose();
    this.scene.clear();
    this.renderer.dispose();
  }
}
