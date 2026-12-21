import { readFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import ts from "typescript";

// 按产物的实际依赖图检查，既能发现缺失分块，也能发现只能部署在域名根目录的地址。
export function checkBuild(read) {
  const visited = new Set();
  let gzip = 0;
  function visit(name) {
    if (visited.has(name)) return;
    visited.add(name);
    const content = read(name);
    if (!content?.length) throw new Error("资源为空或缺失 " + name);
    gzip += gzipSync(content).length;
    const source = content.toString();
    const dependency = ref => {
      if (ref.startsWith("data:") || ref.startsWith("#")) return;
      if (/^[a-z]+:|^[\\/]|[\\%]/i.test(ref)) throw new Error("不可移植的资源路径 " + ref);
      const next = posix.join(posix.dirname(name), ref.split(/[?#]/)[0]);
      if (next === ".." || next.startsWith("../")) throw new Error("资源越过 dist 目录 " + ref);
      visit(next);
    };
    if (name === "index.html") {
      if (!/<script\b[^>]*type="module"[^>]*src="[^"]+"/.test(source)) throw new Error("缺少模块入口");
      for (const tag of source.matchAll(/<(?:script|link|img)\b[^>]*?\s(?:href|src)="([^"]+)"/g)) dependency(tag[1]);
    } else if (name.endsWith(".js")) {
      for (const ref of ts.preProcessFile(source, true, true).importedFiles) dependency(ref.fileName);
    } else if (name.endsWith(".css")) {
      for (const url of source.matchAll(/url\(\s*['"]?([^)'"]+)['"]?\s*\)/g)) dependency(url[1].trim());
    }
  }
  visit("index.html");
  return { files: visited.size, gzip };
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkBuild(name => readFileSync(resolve("dist", name)));
  console.log(`静态交付校验通过，共 ${result.files} 项资源，逐项 gzip 合计 ${(result.gzip / 1024).toFixed(1)} KiB`);
}
