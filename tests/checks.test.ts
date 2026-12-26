import { describe, expect, it } from "vitest";
import { checkEmails } from "@/server/modules/email-checks";
import { refusedReason } from "@/server/modules/refused";

const good = `Hi Sara,

I saw that Clinic One opened a branch in JLT this autumn, and that patients still book by phone at all three locations. We make booking software for clinics, and it answers those calls when your front desk is busy.

Would a 15-minute call on Tuesday at 11am be useful?

If it's not for you, reply no and I won't write again.`;
const base = {
  steps: [1, 2],
  names: ["Sara", "Khan", "Clinic One"],
  facts: "Booking software for clinics. 40 clinics use it.",
  emails: [
    { step: 1, subject: "your JLT branch", body: good },
    { step: 2, subject: "", body: "Hi Sara, did you get a chance to think about the phone bookings in JLT?" },
  ],
};
const withBody = (body: string) => checkEmails({ ...base, emails: [{ ...base.emails[0], body }, base.emails[1]] }).join("\n");

describe("email checks", () => {
  it("passes a clean sequence", () => expect(checkEmails(base)).toEqual([]));

  it("allows known facts and refuses invented numbers", () => {
    expect(withBody(good.replace("booking software", "booking software used by 40 clinics"))).toBe("");
    expect(withBody(good.replace("booking software", "booking software used by 1,200 clinics"))).toMatch(/aren't in the offer.*1200/);
  });

  it.each([
    ["unfilled blank", good.replace("Clinic One", "[Company]"), /unfilled blank/],
    ["merge tag", good.replace("Sara", "{{first_name}}"), /unfilled blank/],
    ["wrong name", good.replace("Sara", "Ahmed"), /greets "ahmed"/],
    ["unknown link", `${good}\nhttps://evil.example/x`, /link/],
    ["no way out", good.split("\n\nIf it's")[0], /easy way out/],
    ["too short", "Hi Sara, buy now. Reply no to stop.", /words/],
  ])("holds: %s", (_, body, why) => expect(withBody(body)).toMatch(why));

  it("holds a missing step, a banned phrase, and allows a link from the brief", () => {
    expect(checkEmails({ ...base, steps: [1, 2, 3] })).toEqual(["Email 3 is missing."]);
    expect(checkEmails({ ...base, avoid: ["Front desk"] }).join()).toMatch(/never to say/);
    const linked = [{ ...base.emails[0], body: `${good}\nhttps://clinic.example/demo.` }, base.emails[1]];
    expect(checkEmails({ ...base, emails: linked, brief: "Link: https://clinic.example/demo" })).toEqual([]);
  });
});

describe("refused businesses", () => {
  it.each(["Emirates National Bank", "Royal Casino", "Gulf Wines & Spirits", "Cloud Vape Shop", "AXA Insurance", "Quick Loans LLC", "كازينو"])("refuses %s", (n) => expect(refusedReason(n)).toBeTruthy());
  it.each(["Dubai Islamic Bank", "Abu Dhabi National Takaful Insurance", "UAE Food Bank", "Alcohol-free Perfumes", "Barakat Juice Bar", "Publicis", "Al Noor Kitchens"])("allows %s", (n) => expect(refusedReason(n)).toBeNull());
});
