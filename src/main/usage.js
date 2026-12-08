// Free plan: up to 10 meetings per calendar month. No limit during the first 30 days after install. Pure functions for easy testing.
const LIMIT = 10, FIRST_DAYS = 30, GB = 1024 ** 3;
function monthKey(iso) { const d = new Date(iso); return d.getFullYear() + '-' + (d.getMonth() + 1); }
function compute({ installedAt, sessions, now = new Date(), bytes = 0, owner = false }) {
  const inst = new Date(installedAt || now); const until = new Date(inst.getTime() + FIRST_DAYS * 864e5);
  const unlimited = owner || now < until;
  const mk = monthKey(now.toISOString()); const used = (sessions || []).filter((s) => s.startedAt && monthKey(s.startedAt) === mk).length;
  const blocked = !unlimited && used >= LIMIT;
  const daysLeft = Math.max(0, Math.ceil((until - now) / 864e5));
  return { plan: 'Free', limit: LIMIT, used, unlimited, unlimitedUntil: until.toISOString(), daysLeft, blocked, bytes, hostedGB: 1, hostedBytes: GB };
}
module.exports = { compute, LIMIT, FIRST_DAYS };
