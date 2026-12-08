const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs');
const os = require('os'), path = require('path'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-')); fs.writeFileSync(path.join(dir, 'codex'), '#!/bin/bash\nif [ "$1" = "login" ]; then echo "Logged in using ChatGPT"; exit 0; fi\nif [ "$1" = "exec" ]; then cat > "' + path.join(dir, 'stdin.txt') + '"; echo fake-codex-answer; exit 0; fi\n', { mode: 0o755 }); process.env.CODEX_PATH = path.join(dir, 'codex'); process.env.FK_DIR = dir;
const codex = require('../src/main/codex');
test('detects install and sign-in', () => { const s = codex.status(); assert.equal(s.installed, true); assert.equal(s.loggedIn, true); });
test('runs a prompt through codex exec and returns the answer', async () => { const out = await codex.run('hello there', { system: 'Be brief.' }); assert.equal(out, 'fake-codex-answer'); const sent = fs.readFileSync(path.join(process.env.FK_DIR, 'stdin.txt'), 'utf8'); assert(sent.includes('Be brief.') && sent.includes('hello there')); });
test('check ok', async () => { assert.deepEqual(await codex.check(), { ok: true }); });
