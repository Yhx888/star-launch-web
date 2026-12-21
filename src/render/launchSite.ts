import * as THREE from "three";

/** 地景全部以发射台中心为原点，跟随发射场一起淡出。 */
export function buildLaunchSite(site: THREE.Group, materials: THREE.Material[]): void {
  const paint = (color: number) => {
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide });
    materials.push(material);
    return material;
  };
  const ivory = paint(0xffecd0);
  const steel = paint(0x698690);
  const shadow = paint(0x23384d);
  const orange = paint(0xe76d4c);
  const light = paint(0xffcc76);
  const box = (x: number, y: number, z: number, w: number, h: number, material: THREE.Material, angle = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), material);
    mesh.position.set(x, y, z);
    mesh.rotation.z = angle;
    site.add(mesh);
  };

  // 每层山脊由连续的三角面铺成，明暗交界沿山坡向下延伸。
  const ridge = (profile: number[], depth: number, palette: number[]) => {
    const vertices: number[] = [];
    const colors: number[] = [];
    const face = (a: number, b: number, c: number, d: number, e: number, f: number, tone: number) => {
      vertices.push(a, b, depth, c, d, depth, e, f, depth);
      const rgb = new THREE.Color(palette[tone]).toArray();
      colors.push(...rgb, ...rgb, ...rgb);
    };
    const ground = (x: number) => Math.sqrt(63.71 ** 2 - x ** 2) - 63.71 - 0.2;
    for (let i = 0; i < profile.length - 1; i++) {
      const x = (i - (profile.length - 1) / 2) * 2.4;
      const y = profile[i]! + ground(x);
      const next = profile[i + 1]! + ground(x + 2.4);
      face(x, y, x + 2.4, next, x + 1.1, ground(x + 1.1) - 7, next > y ? 0 : 1);
      face(x, y, x + 1.1, ground(x + 1.1) - 7, x - 1.3, ground(x - 1.3) - 7, 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const material = paint(0xffffff);
    material.vertexColors = true;
    site.add(new THREE.Mesh(geometry, material));
  };
  ridge([0, 0.7, 1.5, 1, 2.2, 2.8, 4.7, 3.2, 3.8, 2.6, 1.6, 1.3, 2.7, 4.4, 3.8, 5.1, 2.7, 3.6, 1.2, 0.8, 0], -6, [0xb19293, 0x847e94, 0x998695]);
  ridge([-1, 0.5, 1.3, 1.9, 3.5, 2.3, 1.5, 2.7, 1.8, 1, 0.3, 1.7, 1.5, 2.7, 2, 1.6, 3.6, 2.1, 1.2, 0, -1], -4, [0x67788c, 0x475979, 0x526781]);
  ridge([-2, -1, 0.2, 0.8, 1.2, 0.6, 0, 0.9, 0.4, -0.6, -1, 0.1, 0.8, 1.3, 0.4, 0.1, 1, 0.6, -1, -1, -2], 18, [0x395965, 0x244453, 0x2c4c58]);

  // 台基两侧的引桥、支柱和引导灯。
  for (const side of [-1, 1]) {
    box(side * 7, -1.05, 27, 9, 0.3, shadow);
    box(side * 7, -0.86, 27, 9, 0.08, steel);
    for (let i = 0; i < 5; i++) {
      const x = side * (3.5 + i * 1.6);
      box(x, -2.8, 27, 0.3, 3.3, shadow);
      box(x, -0.82, 28, 0.12, 0.09, light);
    }
  }
  box(-0.75, -2.1, 28, 5, 3.2, shadow);
  box(-1, -0.47, 29, 6.5, 0.55, steel);
  box(-1, -0.12, 30, 6.5, 0.24, ivory);
  for (let i = 0; i < 5; i++) box(-2.45 + i * 0.47, -1.05, 30, 0.27, 0.15, light);
  box(-0.75, -2.8, 30, 3.4, 2, steel);
  box(-0.75, -2.9, 31, 3, 1.8, shadow);
  box(-1.8, -1.44, 31, 0.35, 0.34, orange);

  // 塔架的横臂止于箭身外缘，给分级和离架留出轮廓。
  for (let i = 0; i < 6; i++) {
    box(-2.38, 0.54 + i * 1.08, 0.3, 1.39, 0.1, steel, i % 2 ? 0.87 : -0.87);
    box(-2.38, i * 1.08, 0.55, 1.23, 0.13, ivory);
  }
  for (const x of [-2.86, -1.9]) box(x, 3.24, 0.6, 0.17, 6.48, orange);
  for (const y of [2.1, 4.25, 6.47]) {
    box(-1.84, y, 0.85, 2.56, 0.17, ivory);
    box(-1.32, y - 0.25, 0.7, 1.04, 0.09, steel, 0.45);
    box(-0.63, y, 1, 0.12, 0.31, orange);
  }
  box(-2.4, 6.8, 1, 1.15, 0.48, shadow);
  box(-2.4, 6.8, 1.2, 0.93, 0.2, light);
  box(-2.4, 7.09, 1, 1.35, 0.13, ivory);
  box(-2.7, 7.65, 1, 0.055, 1, ivory);
  box(-2.7, 8.17, 1, 0.13, 0.12, orange);
}
