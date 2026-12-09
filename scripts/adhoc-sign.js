// Apple-silicon Macs refuse a modified app whose signature is broken ("is damaged"). Until we have a paid Apple
// certificate, sign ad hoc so the app is valid; the user then only sees the normal "unidentified developer" prompt.
const { execFileSync } = require('child_process');
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
// Tamper resistance baked into the shipped Electron binary: nobody can run it as a plain Node interpreter, attach
// a debugger through environment variables, or make it load app code from outside the packed archive.
async function lock(ctx) {
  const exe = ctx.electronPlatformName === 'darwin' ? path.join(ctx.appOutDir, ctx.packager.appInfo.productFilename + '.app') : path.join(ctx.appOutDir, ctx.packager.appInfo.productFilename + '.exe');
  await flipFuses(exe, { version: FuseVersion.V1, resetAdHocDarwinSignature: ctx.electronPlatformName === 'darwin',
    [FuseV1Options.RunAsNode]: false, [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false, [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true, [FuseV1Options.EnableCookieEncryption]: true });
  console.log('fuses locked', exe);
}
exports.default = async function (ctx) {
  await lock(ctx);
  if (ctx.electronPlatformName !== 'darwin') return;
  const app = path.join(ctx.appOutDir, ctx.packager.appInfo.productFilename + '.app');
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  console.log('ad-hoc signed', app);
};
