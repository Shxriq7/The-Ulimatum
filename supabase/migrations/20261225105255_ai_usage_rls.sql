ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "ai_usage_operator_read" ON public.ai_usage FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id));
