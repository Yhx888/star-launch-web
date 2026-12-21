import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const SIMULATION_DIR = join(__dirname, "../src/simulation");

// AGENTS.md §5.1：src/simulation 是纯物理核心，不得依赖 Three.js、DOM、Web Audio 或浏览器存储。
// 每条规则带中文标签，违规时失败信息能直接定位到具体文件与被禁用法。
const FORBIDDEN_RULES: { label: string; pattern: RegExp }[] = [
  { label: "Three.js 导入", pattern: /(?:from\s*|import\s*|require\(\s*)["']three["']/ },
  { label: "DOM document", pattern: /\bdocument\b/ },
  { label: "DOM window", pattern: /\bwindow\b/ },
  { label: "浏览器存储 localStorage", pattern: /\blocalStorage\b/ },
  { label: "浏览器存储 sessionStorage", pattern: /\bsessionStorage\b/ },
  { label: "Web Audio AudioContext", pattern: /\bAudioContext\b/ },
  { label: "Web Audio webkitAudioContext", pattern: /\bwebkitAudioContext\b/ },
];

describe("物理层导入边界", () => {
  const files = readdirSync(SIMULATION_DIR).filter((f) => f.endsWith(".ts"));

  test("src/simulation 包含预期文件", () => {
    expect(files.length).toBeGreaterThanOrEqual(4);
  });

  for (const file of files) {
    test(`${file} 不导入 Three.js、DOM、Web Audio 或浏览器存储 API`, () => {
      const content = readFileSync(join(SIMULATION_DIR, file), "utf-8");
      const violations = FORBIDDEN_RULES.filter((rule) => rule.pattern.test(content)).map(
        (rule) => rule.label,
      );
      expect(violations, `src/simulation/${file} 出现被禁依赖: ${violations.join("、")}`).toEqual(
        [],
      );
    });
  }
});

test("渲染层仅消费飞行帧，不触发数值积分和预报", () => {
  const dir = join(__dirname, "../src/render");
  for (const name of readdirSync(dir).filter(n => n.endsWith(".ts"))) {
    const source = readFileSync(join(dir, name), "utf8");
    expect(source.match(/\b(?:stepFlight|mapOrbit|forecastFlight|predictFlight|advanceMotion|predictTransfer)\s*\(/g), name).toBeNull();
  }
});

test("页面装配不读取速度矢量或计算轨迹，HUD 不持有可发指令的模拟器", () => {
  const main = readFileSync(join(__dirname, "../src/main.ts"), "utf8");
  expect(main).not.toMatch(/from "\.\/simulation\/(?:physics|flight|vector|orbit)"/);
  const hud = readFileSync(join(__dirname, "../src/ui/hud.ts"), "utf8");
  expect(hud).not.toMatch(/FixedStepSimulator|session\.(input|advance)\(/);
});

test("入口只装配应用，浏览器宿主拥有监听、挂起与释放，键盘不再模拟按钮点击", () => {
  const main = readFileSync(join(__dirname, "../src/main.ts"), "utf8");
  expect(main.match(/\.click\(|requestAnimationFrame\(|addEventListener\(/g)).toBeNull();
  const host = readFileSync(join(__dirname, "../src/platform/browser.ts"), "utf8");
  expect(host.match(/\.click\(/g)).toBeNull();
  for (const event of ["pagehide", "pageshow", "visibilitychange", "webglcontextlost", "webglcontextrestored"]) {
    expect(host).toContain(event);
  }
});

test("游戏核心含全部子目录，不按文件豁免浏览器存储或界面模块", () => {
  const project = join(__dirname, "..");
  const core = JSON.parse(readFileSync(join(project, "tsconfig.core.json"), "utf8"));
  expect(core.compilerOptions.lib).toEqual(["ES2022"]);
  expect(core.compilerOptions.types).toEqual([]);
  expect(core.exclude ?? []).toEqual([]);
  for (const area of ["simulation", "game"]) {
    const dir = join(project, "src", area);
    for (const file of readdirSync(dir, { recursive: true }).map(String).filter(name => name.endsWith(".ts"))) {
      const src = readFileSync(join(dir, file), "utf8");
      expect(src.match(/(?:from|import\()\s*["'](?:three|.*\/(?:platform|ui|render)\/)/g), file).toBeNull();
      if (area === "simulation") expect(src.match(/from\s*["'].*\/game\//g), file).toBeNull();
    }
  }
});

test("视野计算可独立于 WebGL 和 DOM，场景不再承担动态线段缓冲的实现", () => {
  const dir = join(__dirname, "../src/render");
  const scene = readFileSync(join(dir, "scene.ts"), "utf8");
  expect(scene.match(/class OrbitLine|new LineGeometry|function fitTrajectoryView/g)).toBeNull();
  const framing = readFileSync(join(dir, "framing.ts"), "utf8");
  expect(framing.match(/\b(?:window|document|THREE|three)\b/g)).toBeNull();
});

test("自动化用例没有固定用户目录和永远成功的断言", () => {
  const violations: string[] = [];
  for (const file of readdirSync(__dirname).filter(name => name.endsWith(".test.ts"))) {
    const source = readFileSync(join(__dirname, file), "utf8");
    if (/\b[A-Z]:[\\/]Users[\\/]/i.test(source)) violations.push(file + " 依赖本机路径");
    if (/expect\(true\)\.toBe\(true\)/.test(source)) violations.push(file + " 缺少有效断言");
  }
  expect(violations).toEqual([]);
});
