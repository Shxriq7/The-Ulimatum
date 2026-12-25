// Applies supabase/migrations to the database. Runs before `next build` on every deploy.
// Skips (without failing the build) when no database is configured yet, so the app can deploy first.
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

// Previews share the production database. A branch must not change it before it is merged.
if (process.env.VERCEL_ENV === "preview") {
  console.log("[migrate] preview deployment, skipping (migrations run when the branch is merged)");
  process.exit(0);
}

const pick = (...k) => k.map((x) => process.env[x]).find((v) => v && v.trim());
const raw = pick("DIRECT_DATABASE_URL", "POSTGRES_URL_NON_POOLING", "DATABASE_URL", "POSTGRES_URL");
if (!raw) {
  console.log("[migrate] no database configured, skipping");
  process.exit(0);
}
const u = new URL(raw);
const ssl = u.searchParams.get("sslmode");
u.search = "";
if (ssl) u.searchParams.set("sslmode", ssl);

const sql = postgres(u.toString(), { max: 1, prepare: false, onnotice: () => {} });
try {
  await migrate(drizzle(sql), { migrationsFolder: "supabase/migrations" });
  console.log("[migrate] database is up to date");
} finally {
  await sql.end();
}
