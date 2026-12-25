-- Keys are only ever read server-side (Drizzle, postgres role). No client-side access at all.
ALTER TABLE public.agent_keys ENABLE ROW LEVEL SECURITY;
