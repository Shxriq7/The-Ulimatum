import { pgEnum } from "drizzle-orm/pg-core";

/** Role of a person inside a workspace (the agency running campaigns). */
export const memberRole = pgEnum("member_role", ["owner", "admin", "operator"]);

/** Lifecycle of a client account the agency serves. */
export const clientStatus = pgEnum("client_status", ["onboarding", "active", "paused", "churned"]);

export const mailboxProvider = pgEnum("mailbox_provider", ["gmail", "smtp"]);
export const mailboxStatus = pgEnum("mailbox_status", ["pending_auth", "warming", "active", "paused", "revoked", "error"]);

export const campaignStatus = pgEnum("campaign_status", ["draft", "in_review", "approved", "active", "paused", "completed", "archived"]);

/**
 * Prospect funnel stage. Kept deliberately distinct (see handover doc):
 * prospect -> contacted -> respondent -> interested -> qualified.
 * Terminal side exits: not_interested, unsubscribed, bounced, do_not_contact.
 */
export const prospectStage = pgEnum("prospect_stage", [
  "prospect",
  "contacted",
  "respondent",
  "interested",
  "qualified",
  "not_interested",
  "unsubscribed",
  "bounced",
  "do_not_contact",
]);

export const enrollmentStatus = pgEnum("enrollment_status", [
  "pending",
  "active",
  "replied",
  "completed",
  "stopped",
  "bounced",
  "unsubscribed",
  "failed",
]);

export const messageDirection = pgEnum("message_direction", ["outbound", "inbound"]);

export const messageStatus = pgEnum("message_status", [
  "draft",
  "approved",
  "queued",
  "sending",
  "sent",
  "failed",
  "uncertain", // send call errored after possibly reaching Gmail; needs manual check, never auto-retry
  "received",
  "simulated", // dry run (SENDING_ENABLED=false): walked the sequence, nothing left the building
]);

export const replyLabel = pgEnum("reply_label", [
  "interested",
  "question",
  "not_now",
  "not_interested",
  "unsubscribe",
  "out_of_office",
  "bounce",
  "wrong_person",
  "other",
]);

export const opportunityStage = pgEnum("opportunity_stage", [
  "interested",
  "qualified",
  "meeting_booked",
  "proposal",
  "won",
  "lost",
]);

export const suppressionReason = pgEnum("suppression_reason", ["unsubscribe", "bounce", "complaint", "manual", "existing_customer", "competitor"]);
