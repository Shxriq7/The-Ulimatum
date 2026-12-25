ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "invites_operator_all" ON public.invites FOR ALL TO authenticated
  USING (public.is_workspace_member(workspace_id)) WITH CHECK (public.is_workspace_member(workspace_id));
