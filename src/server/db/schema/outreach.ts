import {
  pgTable, text, uuid, integer, timestamp, jsonb, boolean, index, uniqueIndex, real,
} from "drizzle-orm/pg-core";
import { id, timestamps } from "./_shared";
import { clients, workspaces } from "./tenancy";
import {
  campaignStatus, enrollmentStatus, mailboxProvider, mailboxStatus, messageDirection,
  messageStatus, opportunityStage, prospectStage, replyLabel, suppressionReason,
} from "./enums";

const ws = () => uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" });
const client = () => uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" });

/**
 * A sending mailbox. One or more per client, on a client-owned (ideally secondary) domain.
 * OAuth tokens are stored ENCRYPTED (AES-256-GCM, see src/lib/crypto.ts). Never store passwords.
 */
export const mailboxes = pgTable(
  "mailboxes",
  {
    id: id(),
    workspaceId: ws(),
    clientId: client(),
    provider: mailboxProvider("provider").notNull().default("gmail"),
    email: text("email").notNull(),
    displayName: text("display_name"),
    status: mailboxStatus("status").notNull().default("pending_auth"),
    encryptedRefreshToken: text("encrypted_refresh_token"),
    scopes: text("scopes").array(),
    /** Hard cap per day; ramp up during warmup. */
    dailySendLimit: integer("daily_send_limit").notNull().default(20),
    /** Minimum seconds between two sends from this mailbox. */
    minSecondsBetweenSends: integer("min_seconds_between_sends").notNull().default(240),
    /** Sending window in the mailbox's local timezone. */
    timezone: text("timezone").notNull().default("Asia/Dubai"),
    sendWindowStartHour: integer("send_window_start_hour").notNull().default(9),
    sendWindowEndHour: integer("send_window_end_hour").notNull().default(17),
    signatureHtml: text("signature_html"),
    /** Gmail history cursor for incremental reply sync. */
    gmailHistoryId: text("gmail_history_id"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastError: text("last_error"),
    ...timestamps,
  },
  (t) => [uniqueIndex("mailboxes_email_uq").on(t.email), index("mailboxes_client_idx").on(t.clientId)],
);

export const companies = pgTable(
  "companies",
  {
    id: id(),
    workspaceId: ws(),
    clientId: client(),
    name: text("name").notNull(),
    domain: text("domain"),
    industry: text("industry"),
    country: text("country"),
    city: text("city"),
    sizeRange: text("size_range"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [uniqueIndex("companies_client_domain_uq").on(t.clientId, t.domain)],
);

/** A person we may contact. Unique per client by email. */
export const prospects = pgTable(
  "prospects",
  {
    id: id(),
    workspaceId: ws(),
    clientId: client(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    title: text("title"),
    linkedinUrl: text("linkedin_url"),
    stage: prospectStage("stage").notNull().default("prospect"),
    /** Research output saved at prep time (never re-run per send). */
    research: jsonb("research").$type<{
      summary?: string;
      personalizationHooks?: string[];
      sources?: { url: string; note?: string }[];
      researchedAt?: string;
      model?: string;
      fitScore?: number;
      fitReason?: string;
      /** The researcher's call on whether this business is one we may write to. */
      halal?: boolean;
      halalReason?: string;
      /** Emails written outside the app (e.g. in Claude chat) and imported with the CSV. Used instead of AI drafting. */
      preparedEmails?: { step: number; subject: string; body: string }[];
    }>(),
    emailVerified: boolean("email_verified").notNull().default(false),
    source: text("source"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("prospects_client_email_uq").on(t.clientId, t.email),
    index("prospects_stage_idx").on(t.clientId, t.stage),
  ],
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: id(),
    workspaceId: ws(),
    clientId: client(),
    name: text("name").notNull(),
    status: campaignStatus("status").notNull().default("draft"),
    /** Angle + instructions for the AI writer (what to pitch, what to avoid, CTA). */
    brief: text("brief"),
    /** Default sending mailbox for new enrollments. */
    mailboxId: uuid("mailbox_id").references(() => mailboxes.id, { onDelete: "set null" }),
    /** Who approved, and when. Sending is blocked until set. */
    approvedBy: uuid("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    /** Stop the whole sequence for a prospect once they reply (almost always true). */
    stopOnReply: boolean("stop_on_reply").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("campaigns_client_idx").on(t.clientId)],
);

/** Sequence steps: step 1 = first email, 2+ = follow-ups after N days without reply. */
export const sequenceSteps = pgTable(
  "sequence_steps",
  {
    id: id(),
    workspaceId: ws(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    stepNumber: integer("step_number").notNull(),
    delayDays: integer("delay_days").notNull().default(0),
    /** Default templates; per-prospect personalised copies live in `messages` (status=draft/approved). */
    subjectTemplate: text("subject_template"),
    bodyTemplate: text("body_template"),
    /** Reply in the same Gmail thread as the previous step. */
    sameThread: boolean("same_thread").notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex("sequence_steps_campaign_step_uq").on(t.campaignId, t.stepNumber)],
);

/** A prospect's journey through a campaign. The scheduler drives off next_send_at. */
export const enrollments = pgTable(
  "enrollments",
  {
    id: id(),
    workspaceId: ws(),
    clientId: client(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    prospectId: uuid("prospect_id").notNull().references(() => prospects.id, { onDelete: "cascade" }),
    mailboxId: uuid("mailbox_id").references(() => mailboxes.id, { onDelete: "set null" }),
    status: enrollmentStatus("status").notNull().default("pending"),
    currentStep: integer("current_step").notNull().default(0),
    nextSendAt: timestamp("next_send_at", { withTimezone: true }),
    gmailThreadId: text("gmail_thread_id"),
    stoppedReason: text("stopped_reason"),
    /** AI prep state: pending → researching → drafted | error */
    prepStatus: text("prep_status").notNull().default("pending"),
    prepError: text("prep_error"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("enrollments_campaign_prospect_uq").on(t.campaignId, t.prospectId),
    index("enrollments_due_idx").on(t.status, t.nextSendAt),
    index("enrollments_client_prep_idx").on(t.clientId, t.prepStatus),
  ],
);

/** Every email in or out. Outbound rows are created as drafts at prep time, then approved, then sent. */
export const messages = pgTable(
  "messages",
  {
    id: id(),
    workspaceId: ws(),
    clientId: client(),
    enrollmentId: uuid("enrollment_id").references(() => enrollments.id, { onDelete: "set null" }),
    prospectId: uuid("prospect_id").references(() => prospects.id, { onDelete: "set null" }),
    mailboxId: uuid("mailbox_id").references(() => mailboxes.id, { onDelete: "set null" }),
    stepNumber: integer("step_number"),
    direction: messageDirection("direction").notNull(),
    status: messageStatus("status").notNull(),
    fromEmail: text("from_email"),
    toEmail: text("to_email"),
    subject: text("subject"),
    bodyText: text("body_text"),
    bodyHtml: text("body_html"),
    /** Idempotency key for sends: one outbound per (enrollment, step). */
    idempotencyKey: text("idempotency_key").unique(),
    gmailMessageId: text("gmail_message_id"),
    gmailThreadId: text("gmail_thread_id"),
    rfcMessageId: text("rfc_message_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    error: text("error"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("messages_gmail_id_uq").on(t.mailboxId, t.gmailMessageId),
    index("messages_thread_idx").on(t.gmailThreadId),
    index("messages_prospect_idx").on(t.prospectId),
    index("messages_client_dir_idx").on(t.clientId, t.direction, t.receivedAt),
    index("messages_enrollment_idx").on(t.enrollmentId),
  ],
);

/** AI (or human override) label on an inbound reply. Keep history: never overwrite, insert. */
export const replyClassifications = pgTable(
  "reply_classifications",
  {
    id: id(),
    workspaceId: ws(),
    messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
    label: replyLabel("label").notNull(),
    confidence: real("confidence"),
    reasoning: text("reasoning"),
    suggestedReply: text("suggested_reply"),
    /** e.g. "claude-opus-5-5" or "human:<user id>" */
    classifiedBy: text("classified_by").notNull(),
    ...timestamps,
  },
  (t) => [index("reply_classifications_message_idx").on(t.messageId)],
);

/** Interested leads and qualified opportunities surfaced to the client. */
export const opportunities = pgTable(
  "opportunities",
  {
    id: id(),
    workspaceId: ws(),
    clientId: client(),
    prospectId: uuid("prospect_id").notNull().references(() => prospects.id, { onDelete: "cascade" }),
    sourceMessageId: uuid("source_message_id").references(() => messages.id, { onDelete: "set null" }),
    stage: opportunityStage("stage").notNull().default("interested"),
    qualificationNotes: text("qualification_notes"),
    ownerUserId: uuid("owner_user_id"),
    nextActionAt: timestamp("next_action_at", { withTimezone: true }),
    visibleToClient: boolean("visible_to_client").notNull().default(true),
    /** Set once, when the phone notification goes out, so nobody is notified twice about the same person. */
    clientNotifiedAt: timestamp("client_notified_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("opportunities_prospect_uq").on(t.prospectId), index("opportunities_client_stage_idx").on(t.clientId, t.stage)],
);

/**
 * Do-not-contact list. client_id NULL = applies to the whole workspace (e.g. hard bounces, complaints).
 * Checked before EVERY send.
 */
export const suppressions = pgTable(
  "suppressions",
  {
    id: id(),
    workspaceId: ws(),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    email: text("email"),
    domain: text("domain"),
    reason: suppressionReason("reason").notNull(),
    note: text("note"),
    ...timestamps,
  },
  (t) => [index("suppressions_email_idx").on(t.email), index("suppressions_domain_idx").on(t.domain)],
);

/** Append-only audit/event log. Cheap now, priceless later (analytics, debugging, client reports). */
export const events = pgTable(
  "events",
  {
    id: id(),
    workspaceId: ws(),
    clientId: uuid("client_id"),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    type: text("type").notNull(),
    actor: text("actor"),
    payload: jsonb("payload"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("events_entity_idx").on(t.entityType, t.entityId), index("events_ws_created_idx").on(t.workspaceId, t.createdAt)],
);

/** One row per Claude API call: lets us show spend and enforce a hard monthly cap per client. */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: id(),
    workspaceId: ws(),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    webSearches: integer("web_searches").notNull().default(0),
    costMicros: integer("cost_micros").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_usage_client_month_idx").on(t.clientId, t.createdAt)],
);

/**
 * Access keys for outside helpers (a Claude chat per client) to read and write ONE client's data
 * through /api/agent/v1. Only a SHA-256 hash is stored; the key is shown once.
 */
export const agentKeys = pgTable(
  "agent_keys",
  {
    id: id(),
    workspaceId: ws(),
    clientId: client(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    prefix: text("prefix").notNull(),
    createdBy: uuid("created_by"),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("agent_keys_hash_uq").on(t.tokenHash), index("agent_keys_client_idx").on(t.clientId)],
);
