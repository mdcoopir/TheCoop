#!/bin/sh
set -eu

escape_json() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/</\\u003c/g'
}

api_url=$(escape_json "${VITE_API_URL:-}")
firebase_api_key=$(escape_json "${VITE_FIREBASE_API_KEY:-}")
firebase_auth_domain=$(escape_json "${VITE_FIREBASE_AUTH_DOMAIN:-}")
firebase_project_id=$(escape_json "${VITE_FIREBASE_PROJECT_ID:-}")
stripe_publishable_key=$(escape_json "${VITE_STRIPE_PUBLISHABLE_KEY:-}")
adsense_client=$(escape_json "${VITE_ADSENSE_CLIENT_ID:-}")
adsense_slot_home=$(escape_json "${VITE_ADSENSE_SLOT_HOME_HERO:-}")
adsense_slot_search=$(escape_json "${VITE_ADSENSE_SLOT_SEARCH_TOP:-}")
adsense_slot_sidebar=$(escape_json "${VITE_ADSENSE_SLOT_LISTING_SIDEBAR:-}")
adsense_test=$(escape_json "${VITE_ADSENSE_TEST_MODE:-}")

printf 'window.__APP_CONFIG__ = {"VITE_API_URL":"%s","VITE_FIREBASE_API_KEY":"%s","VITE_FIREBASE_AUTH_DOMAIN":"%s","VITE_FIREBASE_PROJECT_ID":"%s","VITE_STRIPE_PUBLISHABLE_KEY":"%s","VITE_ADSENSE_CLIENT_ID":"%s","VITE_ADSENSE_SLOT_HOME_HERO":"%s","VITE_ADSENSE_SLOT_SEARCH_TOP":"%s","VITE_ADSENSE_SLOT_LISTING_SIDEBAR":"%s","VITE_ADSENSE_TEST_MODE":"%s"};\n' \
  "$api_url" \
  "$firebase_api_key" \
  "$firebase_auth_domain" \
  "$firebase_project_id" \
  "$stripe_publishable_key" \
  "$adsense_client" \
  "$adsense_slot_home" \
  "$adsense_slot_search" \
  "$adsense_slot_sidebar" \
  "$adsense_test" \
  > /usr/share/nginx/html/runtime-config.js
