# Setup checklist

These are the steps that need your hands: account sign-ups, keys, and consent screens. Everything else is in code. Budget: $0 except Claude API usage.

## 0. Local machine (E: drive)

```powershell
# PowerShell
E:
mkdir E:\dev; cd E:\dev
git clone https://github.com/Shxriq7/The-Ulimatum.git the-ultimatum
cd the-ultimatum
corepack enable          # gives you pnpm
pnpm install
copy .env.example .env.local
```

Delete the old OneDrive starter at `C:\Users\user\OneDrive\Documents\ChatGPT\THE ULTIMATUM` once this works, because OneDrive syncing `node_modules` causes pain.

## 1. Supabase (database + auth) - about 10 min

1. supabase.com → New project. Name it `the-ultimatum`, pick a strong DB password, region **Middle East / closest to UAE** (or eu-central).
2. **Project Settings → API keys:** copy the URL → `NEXT_PUBLIC_SUPABASE_URL`, the publishable key → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and the secret key → `SUPABASE_SECRET_KEY`.
3. **Connect (top bar) → ORMs / connection string:**
   - Transaction pooler (port **6543**) → `DATABASE_URL`
   - Session pooler (port **5432**) → `DIRECT_DATABASE_URL`
4. Run the migrations: `pnpm db:migrate`
5. **Authentication → Sign In / Providers:** Email enabled. **Authentication → URL Configuration:** Site URL = your Vercel URL. Add redirect URLs `http://localhost:3000/auth/callback` and `https://<your-app>.vercel.app/auth/callback`.
6. **Authentication → Users → Add user:** your email.
7. `pnpm db:seed you@email.com "Friend Co"` creates the workspace, makes you owner, and adds the pilot client.

## 2. Encryption key

```bash
openssl rand -base64 32     # paste into ENCRYPTION_KEY
```

Don't use PowerShell for this. Git Bash ships with Git and has openssl. **Back this key up in a password manager.** If you lose it, every connected mailbox has to be reconnected.

## 3. Google Cloud (Gmail OAuth) - about 15 min

1. console.cloud.google.com → New project `the-ultimatum`.
2. **APIs & Services → Library →** enable **Gmail API**.
3. **Google Auth Platform → Branding:** app name, support email. **Audience:** External. **Data access:** add scopes `gmail.send` and `gmail.readonly`.
4. **Clients → Create client → Web application.** Authorized redirect URIs:
   - `http://localhost:3000/api/google/oauth/callback`
   - `https://<your-app>.vercel.app/api/google/oauth/callback`
   - Copy the ID and secret → `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
5. **Audience → Publish app** ("In production"). Without this, refresh tokens die every 7 days. Unverified is fine for fewer than 100 users; the client sees a "Google hasn't verified this app" screen and clicks _Advanced → continue_. Warn them before the meeting.

## 4. Anthropic - about 3 min

console.anthropic.com → API keys → create a key → `ANTHROPIC_API_KEY`. **Set a monthly spend limit** (e.g. $10) under Billing → Limits.

## 5. Inngest (background jobs) - about 5 min

- **Local:** `pnpm dev` in one terminal and `pnpm jobs:dev` in another. Open http://localhost:8288 to see functions and runs. No keys needed.
- **Production:** app.inngest.com → sign up → **Vercel integration** (it auto-sets `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` and syncs `/api/inngest` on each deploy).

## 6. Vercel (hosting) - about 5 min

1. vercel.com → Add New → Project → import `Shxriq7/The-Ulimatum`. The framework is detected automatically.
2. Paste every var from `.env.local` into **Settings → Environment Variables**, with `APP_URL=https://<your-app>.vercel.app` and `SENDING_ENABLED=false`.
3. Deploy. Check that `https://<your-app>.vercel.app/api/health` returns `{"ok":true}`.
4. Install the Inngest integration (step 5).

## 7. First live test (dry run first)

1. Sign in at `/login` (magic link) → `/ops`.
2. Connect a test mailbox: open `/api/google/oauth/start?clientId=<client id from seed output>`. A UI button comes in the next PR.
3. With `SENDING_ENABLED=false` the pipeline runs end to end and logs `send.dry_run` events, but sends nothing.
4. Send to **your own second address** first. Reply "sounds interesting, call me". Within about 10 minutes it should appear on `/ops` as interested.
5. Only then set `SENDING_ENABLED=true` for real prospects.

## Deliverability rules (non-negotiable)

- Send from a **secondary domain** the client owns (e.g. `getfriendco.com`), never their main domain. Set SPF, DKIM, and DMARC on it.
- New mailbox: warm up for 2 to 3 weeks, then start at 20/day (`mailboxes.daily_send_limit` defaults to 20) and ramp slowly. 30 to 50/day per mailbox is the ceiling. Scale with more mailboxes, not more volume per mailbox.
- Plain text, no tracking pixels, one link max, a real signature, and an easy opt-out line.
