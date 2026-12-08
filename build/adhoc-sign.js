// Without an Apple Developer ID the app is still given an ad-hoc signature, so macOS on Apple silicon
// shows "unidentified developer" (open with right-click, Open) instead of "damaged", and no terminal is needed.
const { execFileSync } = require('child_process');
const path = require('path');
exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  if (process.env.CSC_LINK || process.env.CSC_NAME) return; // a real certificate is being used
  const app = path.join(ctx.appOutDir, ctx.packager.appInfo.productFilename + '.app');
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('xattr', ['-cr', app], { stdio: 'inherit' });
};
