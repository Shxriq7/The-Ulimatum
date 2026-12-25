-- Links are only ever read server-side (Drizzle, postgres role). No client-side access at all.
ALTER TABLE public.access_links ENABLE ROW LEVEL SECURITY;
