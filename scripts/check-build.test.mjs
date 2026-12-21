import { test } from "node:test";
import { strict as assert } from "node:assert";
import { checkBuild } from "./check-build.mjs";

const page = '<link rel="stylesheet" href="./assets/style.css"><script type="module" src="./assets/entry.js"></script>';
const files = {
  "index.html": page, "assets/style.css": "main{}", "assets/entry.js": 'import "./logic.js"',
  "assets/logic.js": 'export const main = 42;'
};

test("静态交付沿入口追踪脚本依赖并统计压缩体积", () => {
  const result = checkBuild(name => files[name]);
  assert.equal(result.files, 4);
  assert.ok(result.gzip > 0);
});

test("生产入口和所有分块必须可在子目录中独立加载", () => {
  for (const invalid of ["/assets/entry.js", "../entry.js", "https://invalid.invalid/entry.js"]) {
    assert.throws(() => checkBuild(name => name === "index.html" ? page.replace("./assets/entry.js", invalid) : files[name]));
  }
  assert.throws(() => checkBuild(name => name === "assets/logic.js" ? undefined : files[name]), /logic.js/);
  assert.throws(() => checkBuild(name => name === "index.html" ? "<html></html>" : files[name]), /入口/);
});
