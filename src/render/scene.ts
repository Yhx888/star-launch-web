import * as THREE from "three";
import { buildLaunchSite } from "./launchSite";
import { planet } from "./planet";
import type { FlightState, RocketConfig, Vector2 } from "../simulation/types";
import { MOON, moonPosition } from "../simulation/physics";
import type { SceneFrame } from "../game/prediction";
import { trajectoryFrame } from "./trajectory";
import type { Trajectory } from "../simulation/transfer";
import {
  EARTH_RADIUS, MAP_SCALE, STAGE_HEIGHTS, STAGE_GAP, flameMountY, launchSiteOpacity, mapApsides,
  mapArrowScale, mapHeight, rocketPose, rocketVisualCenterY, stageBottomY
} from "./framing";
import { launchCameraCenterY, projectScenePoint } from "./projection";
import { OrbitLine, TrailGeometry } from "./lines";

export { predictionTiming } from "../game/prediction";
export * from "./projection";
export * from "./framing";
export * from "./lines";

export function generateStarPositions(): number[] {
  const positions: number[] = [];
  let seed = 1399;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2300; i++) {
    const radius = i < 700 ? 70 + random() * 170 : 240 + random() * 2760;
    const angle = random() * Math.PI * 2;
    positions.push(Math.cos(angle) * radius, Math.sin(angle) * radius, -18 - random() * 12);
  }
  return positions;
}

export function stageVisibility(stageCount: number, currentStage: number): boolean[] {
  return Array.from({ length: stageCount }, (_, index) => index >= currentStage);
}

const daylightPath = new THREE.Color(0x064863);
const daylightBurn = new THREE.Color(0xcf532c);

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
  private stars!: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly earthDisc = planet(EARTH_RADIUS, false);
  private readonly moonDisc = planet(MOON.radius * MAP_SCALE, true);
  private readonly air = new THREE.Mesh(
    new THREE.RingGeometry(EARTH_RADIUS, EARTH_RADIUS + 3, 2048, 16),
    new THREE.ShaderMaterial({
      uniforms: { width: { value: 1 }, opacity: { value: 1 } }, depthWrite: false, transparent: true, side: THREE.DoubleSide,
      vertexShader: `varying vec2 p;
        void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 p;uniform float width, opacity;
        void main(){
          float h=max(0.,length(p)-${EARTH_RADIUS});
          float glow=exp(-h/width);
          vec3 tint=mix(vec3(.23,.62,.91),vec3(.71,.99,.96),glow);
          gl_FragColor=vec4(tint,glow*.65*opacity);
        }`
    })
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
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 500);
    this.camera.position.set(0, 0, 150);
    this.camera.lookAt(0, 0, 0);

    this.scene.add(new THREE.HemisphereLight(0xfff6ed, 0x87a4c1, 2.1));
    const sun = new THREE.DirectionalLight(0xffebce, 2.8);
    sun.position.set(-45, 75, 90);
    this.scene.add(sun);

    this.createStars();
    this.createEarth();
    this.createMoon();
    this.earthDisc.position.z = -7;
    this.air.position.z = -6;
    this.air.renderOrder = -4;
    this.air.material.forceSinglePass = true;
    this.scene.add(this.earthDisc, this.moonDisc, this.air);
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

  private createMoon(): void {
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
    const graphite = new THREE.MeshStandardMaterial({ color: 0x193950, flatShading: true });
    const ivory = new THREE.MeshStandardMaterial({ color: 0xfff6da, flatShading: true });
    const accent = new THREE.MeshStandardMaterial({ color: 0xeb5742, flatShading: true });
    const brass = new THREE.MeshStandardMaterial({ color: 0xffb959, flatShading: true });
    const glint = new THREE.MeshBasicMaterial({ color: 0xc3fff8 });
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
      // 小尺度正交模型在逆光转向时仍需能分辨级间标识。
      const paint = new THREE.MeshStandardMaterial({
        color: stage.color, emissive: stage.color, emissiveIntensity: .24, flatShading: true
      });
      section(0, 0.25, radius * 0.76, radius * 0.48, graphite);
      section(0.04, 0.047, radius * 0.74, radius * 0.71, brass);
      section(0.21, 0.19, radius * 0.73, radius, ivory);
      section(0.4, height - 0.55, radius, radius, paint);
      section(height - 0.15, 0.15, radius, radius, index === 1 ? accent : ivory);
      section(height, STAGE_GAP, radius, radius - 0.06, graphite);
      section(0.395, .065, radius+.006, radius+.006, index === 0 ? brass : graphite);
      section(height-.225, .055, radius+.006, radius+.006, graphite);
      if (index === 0) {
        section(1.78, 0.15, radius + 0.01, radius + 0.01, ivory);
        for (const side of [-1, 1]) {
          const fin = new THREE.Mesh(new THREE.ConeGeometry(.31, 1.31, 4), accent);
          fin.position.set(side * .74, .74, 0);
          fin.rotation.z = side * .34;
          group.add(fin);
        }
      } else if (index === 1) {
        for (let i=0; i<3; i++) {
          const vent = new THREE.Mesh(new THREE.BoxGeometry(.31,.061,.025), graphite);
          vent.position.set(0, .82+i*.145, radius);
          group.add(vent);
        }
        section(1.53,.095,radius+.01,radius+.01,accent);
      } else if (index === 2) {
        const rim = new THREE.Mesh(new THREE.CircleGeometry(0.25, 24), brass);
        const glass = new THREE.Mesh(new THREE.CircleGeometry(0.196, 24), graphite);
        const shine = new THREE.Mesh(new THREE.CircleGeometry(.064, 12), glint);
        shine.position.set(-.066, 1.068, radius+.038);
        group.add(shine);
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
    const cap = new THREE.Mesh(new THREE.ConeGeometry(.145,.41,10), accent);
    cap.position.y = y+1;
    this.rocket.add(nose, cap);
  }

  private createFlame(): THREE.Mesh {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 2.4, 7),
      new THREE.MeshBasicMaterial({ color: 0xff8252, transparent: true, opacity: 0.84 })
    );
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.6, 7), new THREE.MeshBasicMaterial({ color: 0xffefab }));
    core.position.set(0, -0.4, 0.24);
    const jet = new THREE.Mesh(new THREE.ConeGeometry(.146,1.05,7), new THREE.MeshBasicMaterial({ color: 0xfffce2 }));
    jet.position.set(0,-.675,.39);
    flame.add(core,jet);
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
    this.moonDisc.position.set(moonVisual.x, moonVisual.y, 0.45);
    this.flame.visible = state.ignited && state.throttle > 0 && !state.crashed;
    this.flame.scale.y = 0.35 + state.throttle * (0.75 + Math.sin(elapsed * 36) * 0.08);
    this.flame.scale.x = 1 - state.currentStage * 0.15;
    const siteOpacity = launchSiteOpacity(state.altitude);
    const sky = this.mapMode ? 0 : 1 - THREE.MathUtils.smoothstep(state.altitude, 0, 58_000);
    const bay = this.mapMode ? 0 : 1 - THREE.MathUtils.smoothstep(state.altitude, 25, 1450);
    const shell = this.renderer.domElement.parentElement;
    shell?.style.setProperty("--sky", sky.toFixed(3));
    shell?.style.setProperty("--bay", bay.toFixed(3));
    this.earthDisc.visible = bay < 1;
    this.earthDisc.material.uniforms.opacity!.value = 1 - bay;
    this.air.material.uniforms.opacity!.value = 1 - bay;
    this.stars.material.opacity = (1 - sky) * (this.mapMode ? 0.29 : 0.48);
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
      this.prediction.material.color.setHex(this.mapMode ? 0xe4f9ed : 0xa9fff4);
      const bright = THREE.MathUtils.smoothstep(sky, .45, .75);
      this.prediction.material.color.lerp(daylightPath, bright);
      this.burnLine.material.color.setHex(0xffb65c).lerp(daylightBurn, bright);
      this.prediction.material.opacity = this.mapMode ? 0.9 : 0.97;
      this.incoming.material.color.copy(this.prediction.material.color);
      this.incoming.material.opacity = this.mapMode ? 0.79 : 0.74;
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
      this.launchSite.scale.set(padUnit, padUnit, 1);
      this.flame.scale.y = Math.min(this.flame.scale.y, pose.maxFlame);
      this.flame.position.y = flameMountY(STAGE_HEIGHTS, state.currentStage, this.flame.scale.y);
      this.cameraCenter.set(pose.x, pose.y);
      this.rocket.position.set(pose.originX, pose.originY, 2.1);
      this.rocket.rotation.z = state.angle - Math.PI / 2;
      this.rocket.scale.set(scale, scale, THREE.MathUtils.clamp(scale, 0.02, 12));
      if (preview) {
        // 首页把台基放在水面上方。实际驾驶始终使用 rocketPose 的几何中心。
        this.viewHeight = padUnit * Math.max(27, 37 / aspect);
        this.cameraCenter.set(-.199 * this.viewHeight * aspect, EARTH_RADIUS + .026 * this.viewHeight);
      }
      if (bay > 0) {
        // 海湾图水线在 59% 处。固定天空顶边，让水线跟随发射台，避免整层平移留下缝隙。
        const horizon = .5 + (pose.y - EARTH_RADIUS) / this.viewHeight;
        shell?.style.setProperty("--coast-scale", preview ? "1" : Math.max(1, horizon / .59).toFixed(4));
      }
      this.rocket.visible = true;
      this.mapArrow.visible = false;
    }
    this.earthDisc.material.uniforms.extent!.value = this.viewHeight / EARTH_RADIUS;
    this.moonDisc.material.uniforms.extent!.value = this.viewHeight / (MOON.radius * MAP_SCALE);
    this.air.visible = bay < 1 && state.altitude * MAP_SCALE < 2 * this.viewHeight;
    this.air.material.uniforms.width!.value = Math.min(.66, this.viewHeight * .034);
    this.referenceArcs.visible = !this.mapMode && this.viewHeight < 60 && bay === 0;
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
