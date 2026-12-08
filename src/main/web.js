// Decide whether a question needs live web info (weather, news, prices, "today"...).
const RE = /\b(weather|forecast|temperature|rain|tomorrow|today|tonight|this week|latest|news|score|price|stock|rate|exchange|who is the (current|president|ceo|prime)|current|right now|release date|open now|traffic|202\d)\b/i;
function needsWeb(q) { return RE.test(q || ''); }
module.exports = { needsWeb };
