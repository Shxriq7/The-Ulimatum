import "server-only";
import { createClient } from "@supabase/supabase-js";
import { config } from "@/lib/env";

/** The three admin calls we need. Kept narrow so nothing else reaches for the all-powerful key. */
export type AuthAdmin = {
  createUser(email: string, password: string): Promise<{ id: string } | { error: "exists" | "weak_password" | "failed" }>;
  setPassword(userId: string, password: string): Promise<{ error?: "weak_password" | "failed" }>;
  deleteUser(userId: string): Promise<void>;
};

export function supabaseAdmin(): AuthAdmin {
  const { admin } = createClient(config.supabase().url, config.supabaseAdminKey(), { auth: { persistSession: false, autoRefreshToken: false } }).auth;
  return {
    async createUser(email, password) {
      const { data, error } = await admin.createUser({ email, password, email_confirm: true });
      if (data?.user) return { id: data.user.id };
      if (error?.code === "email_exists" || error?.code === "user_already_exists") return { error: "exists" };
      if (error?.code === "weak_password") return { error: "weak_password" };
      console.error("[auth] createUser failed", error?.code, error?.message);
      return { error: "failed" };
    },
    async setPassword(userId, password) {
      const { error } = await admin.updateUserById(userId, { password });
      if (!error) return {};
      if (error.code === "weak_password") return { error: "weak_password" };
      console.error("[auth] setPassword failed", error.code, error.message);
      return { error: "failed" };
    },
    async deleteUser(userId) {
      const { error } = await admin.deleteUser(userId);
      if (error) console.error("[auth] deleteUser failed", error.code, error.message);
    },
  };
}
