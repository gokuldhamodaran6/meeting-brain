// Cheap check: does this text look like English? Used to skip the instant-translation pass for English speech.
const STOP = new Set('the a an and or but if so to of in on at for with from by is are was were be been it this that these those i you he she we they my your our their me him her us them not no yes do does did have has had will would can could should may might what why how who when where which there here just about into than then also very'.split(' '));
function looksEnglish(text) {
  const t = String(text || '').trim(); if (!t) return true;
  const letters = t.match(/\p{L}/gu) || []; if (!letters.length) return true;
  const ascii = letters.filter((c) => c.charCodeAt(0) < 128).length / letters.length;
  if (ascii < 0.9) return false;
  const words = t.toLowerCase().match(/[a-z']+/g) || []; if (words.length < 3) return ascii >= 0.99 && words.every((w) => STOP.has(w) || /^[a-z]{1,3}$/.test(w));
  const hits = words.filter((w) => STOP.has(w)).length;
  return hits / words.length >= 0.22;
}
module.exports = { looksEnglish };
