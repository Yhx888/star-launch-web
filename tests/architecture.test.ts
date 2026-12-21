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
