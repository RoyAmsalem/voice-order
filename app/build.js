// Bundles the demo into one self-contained HTML page (same tiny module
// wrapper as the Noy demo: each ES module becomes a function scope, exports
// exposed through getters so `export let` stays live).
// Usage: node app/build.js [outFile]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || path.join(HERE, "..", "dist", "index.html");
const MODULES = ["menu.js", "engine.js", "art.js", "live.js", "ai.js", "speech.js", "site.js", "voice.js", "ops.js"];
const key = (p) => path.basename(p, ".js");
function wrap(rel) {
  let src = fs.readFileSync(path.resolve(HERE, rel), "utf8");
  const names = [];
  src = src.replace(/^import \* as (\w+) from "([^"]+)";$/gm, (_, n, from) => `const ${n} = __M[${JSON.stringify(key(from))}];`);
  src = src.replace(/^import \{([^}]+)\} from "([^"]+)";$/gm, (_, list, from) => `const {${list.replace(/\s+as\s+/g, ": ")}} = __M[${JSON.stringify(key(from))}];`);
  src = src.replace(/^export \{([^}]+)\};?$/gm, (_, list) => { list.split(",").map((s) => s.trim()).filter(Boolean).forEach((n) => names.push(n)); return ""; });
  src = src.replace(/^export (async function|function|const|let|class) (\w+)/gm, (_, kw, n) => { names.push(n); return `${kw} ${n}`; });
  if (/^\s*(import|export)\s/m.test(src)) throw new Error(`unhandled import/export in ${rel}`);
  return `__M[${JSON.stringify(key(rel))}] = (() => {\n${src}\nreturn { ${[...new Set(names)].map((n) => `get ${n}() { return ${n}; }`).join(", ")} };\n})();`;
}
const js = `"use strict";\nconst __M = {};\n${MODULES.map(wrap).join("\n\n")}\n__M.ops.mount();\n__M.site.boot();\n__M.voice.mount();\n`;
const html = fs.readFileSync(path.join(HERE, "shell.html"), "utf8").replace("/*CSS*/", () => fs.readFileSync(path.join(HERE, "app.css"), "utf8")).replace("/*JS*/", () => js.replace(/<\/script/gi, "<\\/script"));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(`built ${out} (${(html.length / 1024).toFixed(0)} KB)`);
