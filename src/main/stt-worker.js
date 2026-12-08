// Local speech-to-text (Whisper via onnxruntime-node) in a worker thread. Multilingual, auto language detect.
const { parentPort, workerData } = require('worker_threads');
let pipe = null, loading = null, loadedName = null, emb = null, embLoading = null;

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
      device: 'cpu',
      progress_callback: (p) => { if (p.status === 'progress' && p.file && p.file.endsWith('.onnx')) parentPort.postMessage({ type: 'progress', file: p.file, pct: Math.round(p.progress || 0) }); },
    });
    loadedName = name; loading = null;
    parentPort.postMessage({ type: 'ready', model: name });
    return pipe;
  })().catch((e) => { loading = null; const msg = /fetch failed|ENOTFOUND|ECONN|network/i.test(String(e.message)) ? 'Could not download the speech model (about 150 MB, first run only). Check your internet connection and press Start again.' : String(e.message || e); parentPort.postMessage({ type: 'error', error: msg }); throw e; });
  return loading;
}

async function loadEmbedder() {
  if (emb) return emb;
  if (embLoading) return embLoading;
  embLoading = (async () => {
    const { AutoProcessor, AutoModel, env } = await import('@huggingface/transformers');
    env.cacheDir = workerData.cacheDir;
    const processor = await AutoProcessor.from_pretrained('Xenova/wavlm-base-plus-sv');
    const model = await AutoModel.from_pretrained('Xenova/wavlm-base-plus-sv', { dtype: 'q8' });
    emb = { processor, model }; return emb;
  })().catch((e) => { embLoading = null; throw e; });
  return embLoading;
}
async function embed(audio) {
  const { processor, model } = await loadEmbedder();
  const inputs = await processor(audio);
  const out = await model(inputs);
  return Array.from(out.embeddings.data).slice(0, 512);
}

const { looksEnglish } = require('./lang');
const HALLU = /^(thank you\.?|thanks for watching\.?|thanks\.?|bye\.?|you|\.+|\[.*\]|\(.*\)|music|subtitles by.*|amara\.org.*)$/i;

parentPort.on('message', async (m) => {
  try {
    if (m.type === 'load') { await load(m.model); return; }
    if (m.type === 'transcribe') {
      const p = await load(m.model);
      const audio = m.audio instanceof Float32Array ? m.audio : new Float32Array(m.audio.buffer, m.audio.byteOffset || 0, Math.floor((m.audio.byteLength || m.audio.length * 4) / 4));
      const opts = { task: 'transcribe', return_timestamps: false, chunk_length_s: 30 };
      if (m.language) opts.language = m.language;
      const out = await p(audio, opts);
      let text = (out.text || '').trim();
      if (HALLU.test(text)) text = '';
      let english = '';
      if (m.instant && text && !looksEnglish(text)) { try { const o2 = await p(audio, { task: 'translate', language: null, return_timestamps: false, chunk_length_s: 30 }); english = (o2.text || '').trim(); if (HALLU.test(english)) english = ''; } catch {} }
      let embedding = null;
      if (m.embed && audio.length >= 16000 * 1.3) { try { embedding = await embed(audio.length > 16000 * 8 ? audio.subarray(0, 16000 * 8) : audio); } catch (e) { parentPort.postMessage({ type: 'status', text: 'Speaker labels unavailable: ' + String(e.message).slice(0, 80) }); } }
      parentPort.postMessage({ type: 'result', id: m.id, text, english, embedding });
    }
  } catch (e) { parentPort.postMessage({ type: 'result', id: m.id, text: '', error: String(e.message || e) }); }
});
