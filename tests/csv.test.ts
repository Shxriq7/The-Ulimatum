import { describe, expect, it } from "vitest";
import { parseCsv, domainFrom } from "@/server/modules/csv";

describe("csv", () => {
  it("parses quoted fields and maps header aliases", () => {
    const rows = parseCsv('Email,First Name,Company,Website,Job Title\r\n"a@x.com","Ali","Acme, LLC",www.acme.ae,"CEO ""boss"""\n\n');
    expect(rows).toEqual([{ email: "a@x.com", firstName: "Ali", company: "Acme, LLC", website: "www.acme.ae", title: 'CEO "boss"' }]);
  });
  it("derives domains, ignoring free mail", () => {
    expect(domainFrom("https://www.acme.ae/about")).toBe("acme.ae");
    expect(domainFrom(undefined, "ali@acme.ae")).toBe("acme.ae");
    expect(domainFrom(undefined, "ali@gmail.com")).toBeNull();
  });
});

describe("ready-written emails in CSV", () => {
  it("maps subject/body columns in several spellings", async () => {
    const { parseCsv, preparedEmailsFrom } = await import("@/server/modules/csv");
    const rows = parseCsv('email,Subject 1,Body 1,email2_body,Step 3 Subject,body3\na@x.com,Hi,"Line1\\nLine2",Following up,,Last one\n');
    expect(preparedEmailsFrom(rows[0])).toEqual([
      { step: 1, subject: "Hi", body: "Line1\nLine2" },
      { step: 2, subject: "", body: "Following up" },
      { step: 3, subject: "", body: "Last one" },
    ]);
  });
});

describe("reply rules", () => {
  it("catches the obvious cases and leaves the rest to a human", async () => {
    const { classifyByRules } = await import("@/server/modules/reply-rules");
    expect(classifyByRules({ fromEmail: "mailer-daemon@googlemail.com", subject: "Delivery Status Notification", replyBody: "x" })?.label).toBe("bounce");
    expect(classifyByRules({ subject: "Automatic reply: Quick question", replyBody: "I am out" })?.label).toBe("out_of_office");
    expect(classifyByRules({ subject: "Re: hi", replyBody: "Please remove me from your list" })?.label).toBe("unsubscribe");
    expect(classifyByRules({ subject: "Re: hi", replyBody: "Sounds good, call me Tuesday\n\nOn Mon, Ali wrote:\n> unsubscribe link below" })).toBeNull();
  });
});
