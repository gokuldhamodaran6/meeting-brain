const { app, BrowserWindow } = require('electron');
require('../src/main/main.js');
app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 3500));
  const w = BrowserWindow.getAllWindows()[0]; const js = (c) => w.webContents.executeJavaScript(c);
  await js(`document.getElementById('onboard').classList.add('hidden'); document.getElementById('openAcct').click();`);
  await new Promise((r) => setTimeout(r, 1500));
  console.log(JSON.stringify(await js(`['acClaude','acData','acAuth','acUpd','acMsg'].map(i=>document.getElementById(i).textContent)`)));
  await js(`document.getElementById('acKey').value='nope'; document.getElementById('acSave').click();`);
  await new Promise((r) => setTimeout(r, 800));
  console.log('badkey:', await js(`document.getElementById('acMsg').textContent`));
  app.exit(0);
});
