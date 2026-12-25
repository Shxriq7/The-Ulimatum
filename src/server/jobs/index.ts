import { dispatchDueSends, sendStep } from "./functions/sending";
import { prepProspect } from "./functions/prep";
import { scheduleMailboxSync, syncMailbox, classifyInboundReply, alertHuman } from "./functions/replies";

/** Register every background function here. Served at /api/inngest. */
export const functions = [dispatchDueSends, sendStep, scheduleMailboxSync, syncMailbox, classifyInboundReply, alertHuman, prepProspect];
