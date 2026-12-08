// Service endpoints. The anon key is public by design (row level security protects the data).
// Override without rebuilding: put a config.json in the app data folder, or set MB_* env vars.
const fs = require('fs');
const path = require('path');
const DEFAULTS = { supabaseUrl: 'https://otgpgjzvsvtxzmuzpofc.supabase.co', supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im90Z3Bnanp2c3Z0eHptdXpwb2ZjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3MzA3OTMsImV4cCI6MjExMjMwNjc5M30.YXlTupqXTqVGavp5uZ6fotPqku7pGoasZUwoJEiSNT4', updateUrl: '', telemetryOn: true };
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
