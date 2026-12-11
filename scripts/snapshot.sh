#!/usr/bin/env bash
# Saves a copy of all public content (Supabase tables) into data/*.json so GitHub keeps the history.
# Run by .github/workflows/snapshot.yml every hour, or by hand. Only the public (read-only) key is used.
set -euo pipefail
URL="https://nzqkcnatjucamtpkrjml.supabase.co/rest/v1"
KEY="sb_publishable_55qpezHAtmhYlrlJLA45wQ__adoQnsP"
cd "$(dirname "$0")/.."
mkdir -p data
for t in characters gods crowns relationships locations chapters chapter_characters timeline_events timeline_event_characters images notes site_settings story_versions fragments production_steps map_versions map_pins location_versions character_places script_frames; do
  case "$t" in site_settings) o="key";; chapter_characters|timeline_event_characters) o="";; *) o="id";; esac
  curl -fsS --retry 3 "$URL/$t?select=*${o:+&order=$o.asc}" -H "apikey: $KEY" -H "Authorization: Bearer $KEY" | jq -S '.' > "data/$t.json.tmp" || { rm -f "data/$t.json.tmp"; echo "skip $t"; continue; }
  mv "data/$t.json.tmp" "data/$t.json"
done
echo "snapshot done"
