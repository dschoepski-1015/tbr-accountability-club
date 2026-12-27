// Copies the site to dist/, adds the Supabase library, and writes the two public settings into config.js.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
const env = process.env;
const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '';
const key = env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
let role = '';
try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role; } catch {}
if (key.startsWith('sb_secret_') || role === 'service_role') {
  console.error('That is a secret Supabase key. Use the publishable key: this one would be visible to everyone.');
  process.exit(1);
}
if (!url || !key) console.warn('No Supabase settings found: building with the demo shelf only.');
rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true });
mkdirSync('dist/vendor', { recursive: true });
cpSync('node_modules/@supabase/supabase-js/dist/umd/supabase.js', 'dist/vendor/supabase.js');
cpSync('node_modules/zxing-wasm/dist/iife/reader/index.js', 'dist/vendor/zxing.js');
cpSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm', 'dist/vendor/zxing_reader.wasm');
const config = { url, key, photos: !!env.ANTHROPIC_API_KEY, email: env.EMAIL_ENABLED === 'true' };
writeFileSync('dist/config.js', `window.TBR_CONFIG = ${JSON.stringify(config)};\n`);
console.log('Built dist/');
