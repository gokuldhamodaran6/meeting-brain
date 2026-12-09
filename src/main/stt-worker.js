// Local speech-to-text (Whisper via onnxruntime-node) in a worker thread. Multilingual, auto language detect.
const { parentPort, workerData } = require('worker_threads');
let pipe = null, loading = null, loadedName = null;

const MODELS = { tiny: 'onnx-community/whisper-tiny', base: 'onnx-community/whisper-base', small: 'onnx-community/whisper-small' };

async function load(name) {
  if (pipe && loadedName === name) return pipe;
  if (loading) return loading;
  loading = (async () => {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = workerData.cacheDir;
    parentPort.postMessage({ type: 'status', text: `Loading speech model (${name}). First run downloads it once.` });
    pipe = await pipeline('automatic-speech-recognition', MODELS[name] || MODELS.base, {
      dtype: { encoder_model: name === 'tiny' ? 'fp32' : 'fp32', decoder_model_merged: 'q8' },
      device: 'cpu', session_options: { intraOpNumThreads: Math.min(4, Math.max(2, Math.floor(require('os').cpus().length / 2))), interOpNumThreads: 1 }, // leave a couple of cores for the app and the voice model
      progress_callback: (p) => { if (p.status === 'progress' && p.file && p.file.endsWith('.onnx')) parentPort.postMessage({ type: 'progress', file: p.file, pct: Math.round(p.progress || 0) }); },
    });
    loadedName = name; loading = null;
    // time one run on 2 s of faint noise (the first run also warms the engine up) so the app knows if this computer keeps up in real time
    try { const noise = Float32Array.from({ length: 32000 }, () => (Math.random() - 0.5) * 0.004); await pipe(noise, { task: 'transcribe', return_timestamps: false }); const t0 = Date.now(); await pipe(noise, { task: 'transcribe', return_timestamps: false }); parentPort.postMessage({ type: 'bench', model: name, ms: Date.now() - t0 }); } catch {}
    parentPort.postMessage({ type: 'ready', model: name });
    return pipe;
  })().catch((e) => { loading = null; const msg = /fetch failed|ENOTFOUND|ECONN|network/i.test(String(e.message)) ? 'Could not download the speech model (about 150 MB, first run only). Check your internet connection and press Start again.' : String(e.message || e); parentPort.postMessage({ type: 'error', error: msg }); throw e; });
  return loading;
}

const { looksEnglish } = require('./lang');
const HALLU = /^(thank you\.?|thanks for watching\.?|thanks\.?|bye\.?|you|\.+|\[.*\]|\(.*\)|music|subtitles by.*|amara\.org.*)$/i;

parentPort.on('message', async (m) => {
  try {
    if (m.type === 'load') { await load(m.model); return; }
    if (m.type === 'transcribe') {
      const p = await load(m.model);
      const audio = m.audio instanceof Float32Array ? m.audio : new Float32Array(m.audio.buffer, m.audio.byteOffset || 0, Math.floor((m.audio.byteLength || m.audio.length * 4) / 4));
      const opts = { task: 'transcribe', return_timestamps: false, chunk_length_s: 30, max_new_tokens: Math.min(200, Math.ceil(audio.length / 16000 * 7) + 12) }; // a phrase cannot hold more words than that: stops runaway decoding
      if (m.language) opts.language = m.language;
      const out = await p(audio, opts);
      let text = (out.text || '').trim();
      if (HALLU.test(text)) text = '';
      let english = '';
      if (m.instant && text && !looksEnglish(text)) { try { const o2 = await p(audio, { task: 'translate', language: null, return_timestamps: false, chunk_length_s: 30 }); english = (o2.text || '').trim(); if (HALLU.test(english)) english = ''; } catch {} }
      parentPort.postMessage({ type: 'result', id: m.id, text, english });
    }
  } catch (e) { parentPort.postMessage({ type: 'result', id: m.id, text: '', error: String(e.message || e) }); }
});
