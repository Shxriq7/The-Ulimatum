# Setup checklist

The app is already deployed on Vercel (project `the-ultimatum`). These are the steps that need your hands. **Every key goes in Vercel → project → Settings → Environment Variables. Never paste keys in chat.** After adding variables, redeploy (Deployments → ⋯ → Redeploy) so the app picks them up. `/setup` on the live site shows what's connected.

| # | What | Where | Time |
|---|---|---|---|
| 1 | `OWNER_EMAIL` = your login email. Sign-up is closed until it's set; only this email (and people you invite) can get in | Vercel env | 30 s |
| 2 | **Supabase**: Storage → Create Database → Supabase (free) → connect to `the-ultimatum`. Fills in the DB + auth vars. Migrations run on every deploy | Vercel → Storage | 2 min |
| 3 | **Supabase auth URLs**: open the Supabase dashboard (from Vercel → Storage → your DB → Open in Supabase) → Authentication → URL Configuration. Set **Site URL** to your Vercel URL and add `https://<your-app>.vercel.app/auth/callback` to Redirect URLs | Supabase | 1 min |
| 4 | **Optional, paid.** `ANTHROPIC_API_KEY`: console.anthropic.com → API Keys, prepaid credits (start with $5) and a spend limit. Without it the app still runs: emails come from the CSV and you label replies. Default model Haiku 5.5 ≈ $2 per 1,000 prospects; `AI_MONTHLY_CAP_USD` (default 5) caps spend per client | Vercel env | 2 min |
| 5 | **Inngest**: Vercel Marketplace → Inngest → connect to `the-ultimatum`. Runs scheduled sending, reply sync and AI drafting in the background | Vercel Marketplace | 1 min |
| 6 | **Google OAuth** (below). Adds `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Cloud + Vercel env | 10 min |
| 7 | `SENDING_ENABLED=true`, **only** after a dry run and a test to your own address | Vercel env | later |

`ENCRYPTION_KEY` is already set (generated, stored only in Vercel). **Never delete or change it**: every connected mailbox would need reconnecting.

## Google OAuth (Gmail sending + reply sync)

1. console.cloud.google.com → New project `the-ultimatum`.
2. APIs & Services → Library → enable **Gmail API**.
3. Google Auth Platform → **Branding**: app name, support email, home page `https://<your-app>.vercel.app`, privacy policy `https://<your-app>.vercel.app/privacy` (Google won't publish the app without both). **Audience**: External. **Data access**: add `gmail.send` and `gmail.readonly`.
4. **Clients → Create client → Web application**. Authorized redirect URI: `https://<your-app>.vercel.app/api/google/oauth/callback` (add `http://localhost:3000/api/google/oauth/callback` too for local dev).
5. Copy the Client ID / Secret into Vercel env as `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
6. **Audience → Publish app** ("In production"). Without this, Google kills the connection every 7 days. Unverified is fine under 100 users. The mailbox owner sees "Google hasn't verified this app" and clicks _Advanced → continue_. Warn your client first.

## Your first campaign (the happy path)

1. Sign in at `/login` with `OWNER_EMAIL` → **Clients → New client** → fill in **Offer & targeting** (the AI writes from this).
2. **Connect a mailbox** on the client page. The mailbox owner signs in with Google. Set the sender name and signature, and keep the status at `warming` with a cap of 10 to 20 a day at first.
3. **Import prospects** (CSV or paste).
4. **New campaign** → write the brief → **Enroll all prospects** → **Research & draft**. Claude researches each company on the web and writes the first email plus follow-ups.
   **On autopilot, steps 4 to 6 happen by themselves**: confirm the business is halal, click **Start autopilot** on the client page, and follow `docs/CHAT_ROUTINE.md`.
5. Read every draft. Edit, **Save & approve** (or **Approve all drafts** once you trust it).
6. **Approve & launch**. With `SENDING_ENABLED` off it's a dry run, so check the dashboard. Then send to your own second address, reply "interested, call me", and watch it land in **Inbox** labelled within about 10 minutes.
7. Turn `SENDING_ENABLED=true` and go.
8. Invite the client on their page (**Client portal access**). They sign in at `/login` and see only their interested leads.

## Local development (E: drive)

```powershell
E:
mkdir E:\dev; cd E:\dev
git clone https://github.com/Shxriq7/The-Ulimatum.git the-ultimatum
cd the-ultimatum
corepack enable
pnpm install
# Pull the env vars from Vercel (needs the Vercel CLI: npm i -g vercel)
vercel link; vercel env pull .env.local
pnpm dev          # http://localhost:3000
pnpm jobs:dev     # Inngest dev server, http://localhost:8288 (second terminal)
```

Keep it off OneDrive.

## Deliverability rules (non-negotiable)

- Send from a **secondary domain** the client owns (e.g. `getfriendco.com`), never the main one. Set up SPF, DKIM and DMARC.
- Warm a new mailbox for 2 to 3 weeks. Start at 10 to 20 a day and ramp slowly, with a ceiling of 30 to 50 a day per mailbox. Scale with more mailboxes, not volume.
- Plain text, no tracking pixels, one link max, a real signature, and an easy opt-out ("reply 'no' and I won't email again").
