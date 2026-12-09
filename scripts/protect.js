// Release-build step: turns readable source into minified, mangled, string-hidden code so the shipped app cannot be
// copied and re-badged by reading it. Runs ONLY inside the CI checkout (never commit its output).
//   node scripts/protect.js [dir]   (default: ./src)
// Main-process files get string hiding + identifier mangling; hot renderer files are only minified so they stay fast.
const fs = require('fs'), path = require('path');
const JO = require('javascript-obfuscator'), { minify } = require('terser');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..', 'src'));
const SKIP = /(^|[\\/])(preload\.js)$/; // preload stays minified only: it is the contextBridge surface
const HOT = /[\\/]renderer[\\/](audio|dsp|assembler)\.js$|stt-worker\.js$|embed-worker\.js$|child-shim\.js$/;
function walk(d) { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : [])); }
(async () => {
  let n = 0, before = 0, after = 0;
  for (const f of walk(root)) {
    const src = fs.readFileSync(f, 'utf8'); before += src.length;
    const isRenderer = /[\\/]renderer[\\/]/.test(f);
    let out = (await minify(src, { compress: { passes: 2 }, mangle: { toplevel: false }, format: { comments: false }, sourceMap: false, ecma: 2022 })).code;
    if (!isRenderer && !SKIP.test(f) && !HOT.test(f)) {
      out = JO.obfuscate(out, { compact: true, stringArray: true, stringArrayEncoding: ['base64'], stringArrayThreshold: 0.75, rotateStringArray: true, splitStrings: false, identifierNamesGenerator: 'hexadecimal', renameGlobals: false, selfDefending: false, debugProtection: false, controlFlowFlattening: false, deadCodeInjection: false, transformObjectKeys: false, unicodeEscapeSequence: false, target: 'node', sourceMap: false }).getObfuscatedCode();
    }
    fs.writeFileSync(f, out); after += out.length; n++;
  }
  console.log(`protected ${n} files (${before} -> ${after} bytes)`);
})().catch((e) => { console.error(e); process.exit(1); });
