-- =====================================================================
-- Row Level Security + auth wiring.
-- Model: a user sees rows of a workspace if they are a workspace member (operators),
-- or rows of a client if they are a client_user (customer portal, read-only).
-- Server code using DATABASE_URL (postgres role) bypasses RLS; this protects
-- every path that uses a user JWT (supabase-js in the browser / server components).
-- =====================================================================

-- Link profiles to Supabase auth users
ALTER TABLE "profiles"
  ADD CONSTRAINT "profiles_id_auth_users_fk" FOREIGN KEY ("id") REFERENCES auth.users ("id") ON DELETE CASCADE;
--> statement-breakpoint

-- Auto-create a profile row on sign-up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, NEW.raw_user_meta_data ->> 'full_name')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
--> statement-breakpoint
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
--> statement-breakpoint

-- Helper functions (SECURITY DEFINER so they can read membership tables without recursion)
CREATE OR REPLACE FUNCTION public.is_workspace_member(ws uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_members m
    WHERE m.workspace_id = ws AND m.user_id = (SELECT auth.uid())
  );
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.is_client_user(cl uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.client_users c
    WHERE c.client_id = cl AND c.user_id = (SELECT auth.uid())
  );
$$;
--> statement-breakpoint

-- Enable RLS on every table. Default = deny.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'workspaces','profiles','workspace_members','clients','client_users','mailboxes','companies',
    'prospects','campaigns','sequence_steps','enrollments','messages','reply_classifications',
    'opportunities','suppressions','events'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- Profiles: you can read/update yourself
CREATE POLICY "profiles_self_select" ON "profiles" FOR SELECT TO authenticated USING (id = (SELECT auth.uid()));
--> statement-breakpoint
CREATE POLICY "profiles_self_update" ON "profiles" FOR UPDATE TO authenticated USING (id = (SELECT auth.uid()));
--> statement-breakpoint

-- Workspaces & membership: members can read
CREATE POLICY "workspaces_member_select" ON "workspaces" FOR SELECT TO authenticated USING (public.is_workspace_member(id));
--> statement-breakpoint
CREATE POLICY "workspace_members_member_select" ON "workspace_members" FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id));
--> statement-breakpoint

-- Operator tables: full access for workspace members (writes go through server code anyway)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'clients','client_users','mailboxes','companies','prospects','campaigns','sequence_steps',
    'enrollments','messages','reply_classifications','opportunities','suppressions','events'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id)) WITH CHECK (public.is_workspace_member(workspace_id))',
      t || '_operator_all', t
    );
  END LOOP;
END $$;
--> statement-breakpoint

-- Customer portal: read-only, only their client's data, only what we choose to expose
CREATE POLICY "clients_portal_select" ON "clients" FOR SELECT TO authenticated USING (public.is_client_user(id));
--> statement-breakpoint
CREATE POLICY "campaigns_portal_select" ON "campaigns" FOR SELECT TO authenticated USING (public.is_client_user(client_id));
--> statement-breakpoint
CREATE POLICY "opportunities_portal_select" ON "opportunities" FOR SELECT TO authenticated
  USING (visible_to_client AND public.is_client_user(client_id));
--> statement-breakpoint
CREATE POLICY "prospects_portal_select" ON "prospects" FOR SELECT TO authenticated
  USING (public.is_client_user(client_id) AND stage IN ('interested','qualified'));
--> statement-breakpoint
CREATE POLICY "messages_portal_select" ON "messages" FOR SELECT TO authenticated
  USING (public.is_client_user(client_id) AND prospect_id IN (
    SELECT o.prospect_id FROM public.opportunities o WHERE o.visible_to_client
  ));
