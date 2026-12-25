import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { config } from "@/lib/env";

/** Supabase client bound to the current user's session (RLS applies). Server Components / Actions / Route Handlers. */
export async function supabaseServer() {
  const cookieStore = await cookies();
  const { url, key } = config.supabase();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components can't set cookies; proxy.ts refreshes sessions.
        }
      },
    },
  });
}
