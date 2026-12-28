const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const cache = new Map();
function loadLibrary(name) {
  if (cache.has(name)) return cache.get(name).exports;
  const mod = { exports: {} };
  cache.set(name, mod);
  const source = fs.readFileSync(path.join(__dirname, '../../src/lib', name + '.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: n =>
    n.startsWith('@/lib/') ? loadLibrary(n.slice(6)) : n.startsWith('./') ? loadLibrary(n.slice(2)) : require(n),
    Date, URL, process, Buffer, FormData, Object });
  return mod.exports;
}
module.exports = { loadLibrary };
