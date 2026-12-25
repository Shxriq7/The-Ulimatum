import { describe, expect, it } from "vitest";
import { buildMime } from "@/server/integrations/gmail/mime";

describe("mime", () => {
  it("builds threaded plain-text mail with encoded subject", () => {
    const mime = buildMime({ from: "a@x.com", fromName: "Ali", to: "b@y.com", subject: "مرحبا", text: "Hi", inReplyTo: "<abc@mail>" });
    expect(mime).toContain("Subject: =?UTF-8?B?");
    expect(mime).toContain("In-Reply-To: <abc@mail>");
    expect(mime).toContain("References: <abc@mail>");
    expect(mime).toContain(Buffer.from("Hi").toString("base64"));
  });
  it("builds multipart when html is given", () => {
    expect(buildMime({ from: "a@x.com", to: "b@y.com", subject: "s", text: "t", html: "<p>t</p>" })).toContain("multipart/alternative");
  });
});
