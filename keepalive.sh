#!/bin/sh
# Keeps the free Supabase project awake: Supabase pauses free projects after 7 days without activity.
# It reads the two Supabase values from index.html next to it and makes one small database call.
# Run it once a day from cron (see README, "Keep the database awake").
DIR=$(dirname "$0")
URL=$(sed -n "s/^const SUPABASE_URL *= *'\([^']*\)'.*/\1/p" "$DIR/index.html")
KEY=$(sed -n "s/^const SUPABASE_KEY *= *'\([^']*\)'.*/\1/p" "$DIR/index.html")
case "$URL$KEY" in *PASTE_*|"") echo "Supabase values not found in index.html"; exit 1;; esac
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL/rest/v1/rpc/is_teacher" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d '{}')
echo "$(date '+%F %T') Supabase answered $code"
[ "$code" = 200 ]
