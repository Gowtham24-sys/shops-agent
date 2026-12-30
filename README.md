# NearShop (first version)

Owners add their shop and items. Customers open the shop link and ask about price or stock.
Prices come only from the owner's saved data. Unknown questions go to the owner.

## Go online
1. **Supabase database:** run `supabase/migrations/001_init.sql`.
2. **Functions:** deploy `chat` (JWT check OFF) and `gemini-key` (JWT check ON).
3. **Secrets** (Supabase dashboard → Edge Functions → Secrets; never put these in the code or in a chat):
   - `GEMINI_API_KEY`: the default AI key from aistudio.google.com/apikey
   - `KEY_ENCRYPTION_SECRET`: any long random text; do not change it later
4. **`public/config.js`:** fill the project URL and the *publishable* key (never the secret/service key).
5. **GitHub + Cloudflare:** push this folder to a repo. Cloudflare → Workers & Pages → Create → import the repo. No build command.
6. **Sign-in:** Supabase → Authentication → URL Configuration: set Site URL to the Cloudflare address.
   For Google sign-in, create an OAuth client in Google Cloud and add it under Authentication → Providers → Google.
   The email link works only for your own team's emails until you set up your own email sender (SMTP).

## Test on a computer (Node 22.18+)
    node --test tests/logic.test.mjs   # chat rules
    node tests/dev_server.mjs          # demo at http://127.0.0.1:8787 (no real sign-in or AI)
    sh tests/run_db.sh                 # database security (Linux with Postgres 16)

## Not built yet
Price search across shops, notifications, voice entry, income/expense, admin page
(to block a shop now: set `blocked = true` in the Supabase table editor).
