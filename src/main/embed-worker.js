// Voice embeddings (who is speaking) in their own thread, so they run IN PARALLEL with speech-to-text
// instead of making every phrase wait for both.
const { parentPort, workerData } = require('worker_threads');
let emb = null, embLoading = null;
async function loadEmbedder() {
  if (emb) return emb;
  if (embLoading) return embLoading;
  embLoading = (async () => {
    const { AutoProcessor, AutoModel, env } = await import('@huggingface/transformers');
    env.cacheDir = workerData.cacheDir;
    const processor = await AutoProcessor.from_pretrained('Xenova/wavlm-base-plus-sv');
    const model = await AutoModel.from_pretrained('Xenova/wavlm-base-plus-sv', { dtype: 'q8', session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 } });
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


parentPort.on('message', async (m) => {
  if (m.type !== 'embed') return;
  try {
    const audio = m.audio instanceof Float32Array ? m.audio : new Float32Array(m.audio.buffer, m.audio.byteOffset || 0, Math.floor((m.audio.byteLength || m.audio.length * 4) / 4));
    parentPort.postMessage({ type: 'embedding', id: m.id, embedding: await embed(audio.length > 16000 * 8 ? audio.subarray(0, 16000 * 8) : audio) });
  } catch (e) { parentPort.postMessage({ type: 'embedding', id: m.id, embedding: null, error: String(e.message || e).slice(0, 160) }); }
});
