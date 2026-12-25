# Per-client chat routine (no API key needed)

Each client (friend) gets their own Claude chat in this project. That chat does the thinking for **one** client:
research, drafting, and sorting replies. The app does everything else: sending on schedule, stopping on reply,
unsubscribes, bounces, and the client portal. **Nothing the chat writes is emailed until you approve and launch it in the console.**

## One-time setup per client (you, about 5 minutes)
1. Ops → Clients → the client → **Client portal access** → **Create invite link**, and send it on WhatsApp. They choose a password, answer the guided setup, and it lands in **Offer** and **ICP**
   (the chat writes from these). Or fill those in yourself, and they can check them later.
2. Import prospects (CSV), create a campaign, write the brief, click **Enroll all prospects**.
3. Same client page → **Chat connection** → **Create key**. Copy the key (shown once).
4. In the client's chat, paste the routine below together with the key. Keep the key in that chat only. Revoke it any time from the same card.

## The routine (paste this into the client's chat)

> You run outreach for one client in THE ULTIMATUM. API base: `https://the-ultimatum-seven.vercel.app/api/agent/v1`.
> Send `Authorization: Bearer <KEY>` on every call. Every run, do this in order:
>
> 1. `GET /context` and read the client's offer, ICP, campaign brief, steps, `doNotContact` and `rules`. Follow `offer.avoid`. If
>    `client.setupComplete` is false and the offer looks thin, tell me what's missing before you write.
> 2. `GET /prospects?limit=25`. For each prospect, read their company website (and LinkedIn if given). Find 1 or 2 specific,
>    true facts. Score fit from 0 to 10 against the ICP. Write one email per campaign step, following `rules`.
>    Follow-ups can leave the subject empty. If a prospect clearly doesn't fit (score under 4), still send research with the
>    low score and short honest emails, and tell me which ones to drop.
> 3. `POST /drafts` with a JSON array of up to 25 items:
>    `{ "enrollmentId", "research": { "summary", "personalizationHooks", "sources": [{ "url" }], "fitScore", "fitReason" }, "emails": [{ "step", "subject", "body" }] }`.
>    Check each result for `error` and fix or report it.
> 4. `GET /replies?limit=25`. Label each one: `interested`, `question`, `not_now`, `not_interested`, `unsubscribe`,
>    `out_of_office`, `bounce`, `wrong_person` or `other`. For `interested` and `question`, write a short suggested reply.
>    `POST /replies/{messageId}/label` with `{ "label", "reasoning", "suggestedReply" }`.
> 5. Report back in a few lines: how many drafted, how many replies labelled, and every interested lead by name, so I can
>    answer them fast. Never invent facts. Never contact anyone yourself.

Then in the console: open the campaign, review and edit the drafts, **Approve all drafts**, **Launch**. Answer interested
replies from **Inbox**.

## If the chat can't reach the app
The chat's cloud environment must allow `the-ultimatum-seven.vercel.app` (Project settings → Cloud environment).
Until then, use the CSV fallback:
1. Client page → **Download prospects that need emails**. Give the file to the chat and ask it to fill
   `subject1, body1, subject2, body2, subject3, body3` and give the CSV back.
2. Client page → **Import CSV** with that file (known emails get their emails attached).
3. Campaign → **Load written emails** → review → approve → launch.
4. Label replies yourself in **Inbox**. Bounces, out-of-office and unsubscribes are labelled automatically.

## What always works without any chat running
- A reply stops that prospect's follow-ups immediately.
- Unsubscribe requests, bounces and out-of-office are caught by rules. Unsubscribes and bounces are suppressed for good.
- Sends respect the send window, daily caps and the do-not-contact list. `SENDING_ENABLED=false` means nothing leaves.

## Later: switch the AI on inside the app
Add `ANTHROPIC_API_KEY` in Vercel. The default model is Haiku 5.5 (about $2 per 1,000 prospects), capped at
`AI_MONTHLY_CAP_USD` per client (default $5). Drafts a chat already sent are kept.
