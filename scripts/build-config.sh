#!/bin/sh
# Landed, deployed as its own Vercel project (Root Directory = landed).
# Writes assets/js/supabase-config.js from the environment variables set in
# Vercel → Project → Settings → Environment Variables:
#   VITE_SUPABASE_URL        https://....supabase.co
#   VITE_SUPABASE_ANON_KEY   the publishable key
# Both must be of type Config, not Secret: the VITE_ prefix makes them public,
# and the anon key is public by design — row level security is what protects
# the data, not the key.
set -e

mkdir -p assets/js

if [ -z "$VITE_SUPABASE_URL" ] || [ -z "$VITE_SUPABASE_ANON_KEY" ]; then
  echo "No Supabase environment variables found — Landed will load without a backend."
  exit 0
fi

cat > assets/js/supabase-config.js <<CONFIG
/* Generated at build time from the Vercel environment variables. */
window.SUPABASE_CONFIG = {
  url: "$VITE_SUPABASE_URL",
  anonKey: "$VITE_SUPABASE_ANON_KEY"
};
CONFIG

echo "landed/assets/js/supabase-config.js written from environment variables."
