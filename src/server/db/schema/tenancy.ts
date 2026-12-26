import { pgTable, text, uuid, uniqueIndex, index, integer, jsonb, timestamp } from "drizzle-orm/pg-core";
import { id, timestamps } from "./_shared";
import { clientStatus, memberRole } from "./enums";

/**
 * A workspace is the top-level tenant. Today: one workspace = THE ULTIMATUM agency.
 * Later (SaaS): every agency/customer that signs up gets its own workspace.
 * EVERY tenant-owned row carries workspace_id so RLS stays a one-liner.
 */
export const workspaces = pgTable("workspaces", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  ...timestamps,
});

/** Mirror of auth.users with app-level profile data. id = auth.users.id */
export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull(),
  fullName: text("full_name"),
  ...timestamps,
});

/** Internal operators (agency staff) and their role in a workspace. */
export const workspaceMembers = pgTable(
  "workspace_members",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("operator"),
    ...timestamps,
  },
  (t) => [uniqueIndex("workspace_members_ws_user_uq").on(t.workspaceId, t.userId)],
);

/** A business the agency generates leads for. */
export const clients = pgTable(
  "clients",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    website: text("website"),
    status: clientStatus("status").notNull().default("onboarding"),
    /** What the client sells, proof points, tone. Fed to the AI when drafting. */
    offer: jsonb("offer").$type<{
      /** What the company is and where it's based. */
      about?: string;
      summary?: string;
      valueProps?: string[];
      proofPoints?: string[];
      callToAction?: string;
      tone?: string;
      /** Words, claims or promises the emails must never contain. */
      avoid?: string[];
    }>(),
    /** Ideal customer profile & targeting rules agreed with the client. */
    icp: jsonb("icp").$type<{
      markets?: string[];
      industries?: string[];
      companySizes?: string[];
      roles?: string[];
      exclusions?: string[];
      qualificationCriteria?: string[];
    }>(),
    /** Guided setup in the portal: furthest step reached (index into STEPS in src/lib/profile.ts). */
    onboardingStep: integer("onboarding_step").notNull().default(0),
    onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
    /** Set = emails that pass the automatic checks go out with nobody approving them. Moves to "now" on every resume. */
    autopilotAt: timestamp("autopilot_at", { withTimezone: true }),
    /** Why status is "paused", when the system or the client's chat paused it. */
    pausedReason: text("paused_reason"),
    ...timestamps,
  },
  (t) => [index("clients_ws_idx").on(t.workspaceId)],
);

/** Client-side people who can log into the customer portal (read-only view of their pipeline). */
export const clientUsers = pgTable(
  "client_users",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("client_users_client_user_uq").on(t.clientId, t.userId)],
);

/**
 * Pending access. Sign-up is closed: only OWNER_EMAIL or an invited email can create an account.
 * client_id NULL = operator invite (agency staff); set = customer-portal invite.
 */
export const invites = pgTable(
  "invites",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: memberRole("role").notNull().default("operator"),
    invitedBy: uuid("invited_by"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("invites_email_idx").on(t.email)],
);

/**
 * A link an operator copies and sends themselves (WhatsApp etc.), so access never depends on email delivery.
 * Single use, expiring, revocable, tied to one client. Only the hash is stored.
 * user_id NULL = invite (creates a login); set = lets that existing portal user choose a new password.
 */
export const accessLinks = pgTable(
  "access_links",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => profiles.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: uuid("created_by"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("access_links_client_idx").on(t.clientId)],
);

/** One phone or browser where a portal user turned notifications on. Deleted when they turn them off, sign out, or the push service drops it. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    ...timestamps,
  },
  (t) => [index("push_subscriptions_client_idx").on(t.clientId)],
);
