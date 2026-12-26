-- Devices are only ever read server-side (Drizzle, postgres role). No client-side access at all.
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- People who answered before notifications existed are old news.
UPDATE public.opportunities SET client_notified_at = created_at WHERE client_notified_at IS NULL;
