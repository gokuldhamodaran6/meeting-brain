// Keeps live transcription real-time. If speech-to-text takes longer than the speech itself (a slow or busy computer), the phrases
// pile up and the app seems to freeze. The governor watches that and steps down to a lighter model, never back up in the same session.
const ORDER = ['small', 'base', 'tiny'];
class SpeedGovernor {
  constructor({ slow = 0.9, strikes = 3, backlog = 3 } = {}) { Object.assign(this, { slow, strikes, backlog }); this.rtf = null; this.hits = 0; }
  // took/dur = seconds to transcribe / seconds of speech; backlog = phrases waiting. Returns the lighter model to switch to, or null.
  record(model, took, dur, backlog = 0) {
    if (!(dur > 0.6)) return null;
    const r = took / dur; this.rtf = this.rtf == null ? r : 0.6 * this.rtf + 0.4 * r;
    const bad = this.rtf > this.slow || backlog >= this.backlog; this.hits = bad ? this.hits + 1 : Math.max(0, this.hits - 1);
    if (this.hits < this.strikes) return null;
    const next = ORDER[ORDER.indexOf(model) + 1]; this.hits = 0; this.rtf = null; return next || null;
  }
  // One timed run on a short clip right after a model loads. Whisper always does a fixed amount of work per phrase, so if a 2 second clip
  // takes longer than about a second and a half, ordinary phrases will not keep up with speech: step down before the meeting starts.
  static calibrate(model, ms, limit = 1500) { const lighter = ORDER[ORDER.indexOf(model) + 1]; return ms > limit && lighter ? lighter : null; }
  static pick(requested, auto) { return auto && ORDER.indexOf(auto) > ORDER.indexOf(requested) ? auto : requested; }
}
module.exports = { SpeedGovernor, ORDER };
