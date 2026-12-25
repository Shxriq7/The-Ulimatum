/**
 * Bootstrap: create the agency workspace and make an existing Supabase user its owner.
 *   1. Supabase dashboard → Authentication → Users → "Add user" (your email)
 *   2. pnpm db:seed you@example.com "Pilot Client Name"
 */
import postgres from "postgres";

const [email, clientName] = process.argv.slice(2);
if (!email) {
  console.error('Usage: pnpm db:seed <owner-email> ["First client name"]');
  process.exit(1);
}
const url = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL missing (.env.local)");
const sql = postgres(url, { prepare: false, max: 1 });

try {
  const [user] = await sql`select id, email from auth.users where lower(email) = lower(${email})`;
  if (!user) throw new Error(`No Supabase auth user with email ${email}. Add it in Authentication → Users first.`);

  await sql`insert into profiles (id, email) values (${user.id}, ${user.email}) on conflict (id) do nothing`;
  const [ws] = await sql`
    insert into workspaces (name, slug) values ('The Ultimatum', 'the-ultimatum')
    on conflict (slug) do update set name = excluded.name returning id`;
  await sql`
    insert into workspace_members (workspace_id, user_id, role) values (${ws.id}, ${user.id}, 'owner')
    on conflict (workspace_id, user_id) do update set role = 'owner'`;
  console.log(`✓ workspace ${ws.id}, owner ${user.email}`);

  if (clientName) {
    const [c] = await sql`insert into clients (workspace_id, name) values (${ws.id}, ${clientName}) returning id`;
    console.log(`✓ client "${clientName}" ${c.id}`);
  }
} finally {
  await sql.end();
}
