// Service endpoints. Empty until the backend exists; features that need them stay off.
// Override without rebuilding: put a config.json in the app data folder, or set MB_* env vars.
const fs = require('fs');
const path = require('path');
const DEFAULTS = { supabaseUrl: '', supabaseAnonKey: '', updateUrl: '', telemetryOn: true };
let extra = {};
function load(dir) { try { extra = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')); } catch { extra = {}; } }
function get() {
  return {
    ...DEFAULTS, ...extra,
    ...(process.env.MB_SUPABASE_URL ? { supabaseUrl: process.env.MB_SUPABASE_URL } : {}),
    ...(process.env.MB_SUPABASE_ANON_KEY ? { supabaseAnonKey: process.env.MB_SUPABASE_ANON_KEY } : {}),
    ...(process.env.MB_UPDATE_URL ? { updateUrl: process.env.MB_UPDATE_URL } : {}),
  };
}
module.exports = { load, get };
