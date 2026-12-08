// Boots the real app under xvfb, loads a realistic multi-speaker scene, screenshots it.
// Run: xvfb-run -a npx electron --no-sandbox test/ui-smoke.js [scene]
const { app, BrowserWindow, nativeTheme } = require('electron');
require('../src/main/main.js');
const scene = process.argv[process.argv.length - 1];
process.on('unhandledRejection', (e) => { console.log('FAIL', e && e.message); app.exit(1); });
app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 3500));
  const w = BrowserWindow.getAllWindows()[0]; nativeTheme.themeSource = process.env.THEME || 'dark'; w.setSize(1280, 820); w.show();
  const js = (c) => w.webContents.executeJavaScript(c);
  await js(`document.getElementById('onboard').classList.add('hidden');`);
  if (!/^(prepare|script|memory|onboard|perf)$/.test(scene)) await js(`view('live')`);
  if (scene === 'onboard') { await js(`document.getElementById('onboard').classList.remove('hidden')`); }
  else if (scene === 'memory') { await js(`view('memory')`); }
  else if (scene === 'prepare') {
    await js(`(async()=>{ view('prepare'); brief=blank(); $('#bDesc').value='Weekly performance review with my CEO. Covers this week numbers, risks and what I need from him.'; await persistBrief();
      brief.files=[{name:'weekly-report.xlsx',text:'Revenue growth 12%. Churn 1.8%. Enterprise drove the gain.'}]; brief=await mb.call('brief:save',{brief});
      await addUpdate('CRM migration is 70% done, blocked on data mapping until Friday'); await $('#bGen').onclick(); })()`);
    await new Promise((r) => setTimeout(r, 4000));
  }
  else if (scene === 'perf') {
    await js(`view('live')`);
    const r = await js(`(async()=>{ const t0=performance.now(); for(let i=0;i<600;i++){ commit({stream:i%3?'sys':'mic', spk:i%4, text:'Line number '+i+' about the quarterly numbers and the CRM rollout plan for next week.'}); }
      const t1=performance.now(); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); const t2=performance.now();
      return {commitMs:Math.round(t1-t0), paintMs:Math.round(t2-t1), dom:document.querySelectorAll('#transcript .msg').length, queued:aq.length, inflight:aRun, lines:lines.length}; })()`);
    console.log('PERF', JSON.stringify(r));
  }
  else if (scene === 'script') {
    await js(`(async()=>{ view('script'); $('#scriptText').value="Good morning everyone. Today I want to walk you through our quarterly results.\\n\\nRevenue grew by twelve percent, driven mostly by the enterprise segment. Our retention improved, and churn fell to a record low.\\n\\nLet me start with the numbers. First, revenue. Then the customers behind it, and finally what we plan to do next quarter."; script.follower=new ScriptFollower($('#scriptText').value); scriptRender($('#scriptText').value); script.active=true; $('#scriptEdit').classList.add('hidden'); $('#scriptRead').classList.remove('hidden'); scriptHear('good morning everyone today I want to walk you through our quarterly result'); scriptHear('revenue grew by twelve percent driven mostly by'); })()`);
  }
  else {
    await js(`(async()=>{
      const t=Date.now(); spkCount=3; setLive(true);
      lines=[
       {id:1,stream:'sys',spk:0,text:'Good morning everyone, thanks for joining.',fixed:'Good morning everyone, thanks for joining.',lang:'English',translation:'Good morning everyone, thanks for joining.',terms:[],analyzed:true,ts:t-60000},
       {id:2,stream:'sys',spk:1,text:'Priya, before we start, naan indha quarter-ku EBITDA numbers review pannanum.',fixed:'Priya, before we start, naan indha quarter-ku EBITDA numbers review pannanum.',lang:'Mixed: Tamil + English',translation:'Priya, before we start, I need to review the EBITDA numbers for this quarter.',terms:[{term:'EBITDA',meaning:'profit before interest, tax, depreciation and amortisation'}],analyzed:true,ts:t-45000},
       {id:3,stream:'mic',spk:null,text:'Sure, I can take that after the product update.',fixed:'Sure, I can take that after the product update.',lang:'English',translation:'Sure, I can take that after the product update.',terms:[],analyzed:true,ts:t-30000},
       {id:4,stream:'sys',spk:2,text:"Let's discuss a very commonly asked question: how does success look for stakeholders as a business?",fixed:"Let's discuss a very commonly asked question: how does success look for stakeholders as a business?",lang:'English',translation:"Let's discuss a very commonly asked question: how does success look for stakeholders as a business?",terms:[{term:'stakeholders',meaning:'people affected by or invested in a project'}],question:true,analyzed:true,ts:t-8000}];
      seq=4; spkNames={1:'Priya'}; renderAll();
      assembler.add({key:'sys:1',who:'sys',stream:'sys',spk:1,text:'And one more thing about the budget while we are'});
      await ask(lines[3].fixed,{auto:true});
      $('#interviewBanner').classList.add('hidden');
    })()`);
    await new Promise((r) => setTimeout(r, 3000));
    if (scene === 'overlay') { await js(`overlay=true;document.body.classList.add('overlay')`); w.setSize(430, 700); await new Promise((r) => setTimeout(r, 600)); }
  }
  await new Promise((r) => setTimeout(r, 700));
  require('fs').writeFileSync('/tmp/shot-' + (scene.match(/^(onboard|memory|overlay|prepare|script|perf)$/) ? scene : 'live') + '-' + (process.env.THEME || 'dark') + '.png', (await w.webContents.capturePage()).toPNG());
  console.log('OK', scene, await js(`document.querySelectorAll('.msg').length`), 'replies', await js(`document.querySelectorAll('.reply').length`), 'vocab', await js(`document.querySelectorAll('.beat .v').length`));
  app.exit(0);
});
