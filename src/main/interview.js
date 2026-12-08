// Detects when a call looks like a job interview. In that case live answer drafting is switched off
// (practice mode still works). Needs two independent signals so ordinary meetings are not affected.
const SIGNALS = [
  /\b(tell me about yourself|walk me through your (resume|cv|background)|why do you want to (work|join)|why should we (hire|pick)|what are your (strengths|weaknesses)|where do you see yourself)\b/i,
  /\b(this (interview|role|position) (is|will)|thanks? for (applying|interviewing)|(next|final) round|behavioral (question|interview)|technical (interview|round)|our hiring (manager|team)|the recruiter)\b/i,
  /\b(describe a time (when|you)|tell me about a time|give me an example of a time|how would you handle|what('s| is) your (expected )?salary)\b/i,
  /\b(coding (challenge|question)|system design (question|round)|leetcode|whiteboard)\b/i,
];

function looksLikeInterview(lines) {
  const text = (lines || []).map((l) => (typeof l === 'string' ? l : l.text)).join(' \n');
  let hits = 0;
  for (const re of SIGNALS) if (re.test(text)) hits++;
  return hits >= 2;
}
module.exports = { looksLikeInterview };
