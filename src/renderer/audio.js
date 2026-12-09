// Capture: microphone ("You") and system audio loopback ("Them"), each at 16 kHz mono into a Segmenter.
class Capture {
  constructor(label, stream, onSegment, onLevel, opts = {}) {
    this.label = label; this.stream = stream; this.keepClean = opts.cleanAudio !== false; this.onLevel = onLevel; this.chunks = null;
    this.dn = (typeof Denoiser !== 'undefined' && opts.denoise !== false) ? new Denoiser({ gmin: opts.gmin }) : null;
    this.seg = new Segmenter({ onPartial: opts.onPartial ? (a) => opts.onPartial(label, a) : null, gate: this.dn ? new VoiceGate() : null, onSegment: (a, meta) => onSegment(label, a, meta), onLevel: (r, a) => this.onLevel && this.onLevel(label, r, a) });
  }
  async start() {
    this.ctx = new AudioContext({ sampleRate: 16000 });
    await this.ctx.audioWorklet.addModule('worklet.js');
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'tap');
    this.node.port.onmessage = (e) => { if (this.chunks) this.chunks.push(e.data); if (this.dn) { const clean = this.dn.process(e.data); this.seg.feed(e.data, this.dn.feat, this.keepClean ? clean : null); } else this.seg.feed(e.data); };
    const mute = this.ctx.createGain(); mute.gain.value = 0; // keep graph alive without playing mic back
    this.src.connect(this.node); this.node.connect(mute); mute.connect(this.ctx.destination);
  }
  stop() { try { this.seg.flush(); this.stream.getTracks().forEach((t) => t.stop()); this.ctx.close(); } catch {} }
}

async function openMic() {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
}
async function openSystemAudio() {
  const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  s.getVideoTracks().forEach((t) => { t.stop(); s.removeTrack(t); });
  if (!s.getAudioTracks().length) throw new Error('No system audio available. On macOS allow Screen Recording for Meeting Brain (needs macOS 13+).');
  return s;
}
