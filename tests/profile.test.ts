import { describe, expect, it } from "vitest";
import { PROFILE_FIELDS, missingAnswers, parseDoNotContact } from "@/lib/profile";

describe("client profile answers", () => {
  it("normalises websites and refuses anything that isn't http(s)", () => {
    expect(PROFILE_FIELDS.website.parse("acme.com")).toBe("https://acme.com");
    expect(PROFILE_FIELDS.website.parse("")).toBe("");
    for (const bad of ["javascript:alert(1)", "not a site", "https://user@acme.com", "acme"]) expect(PROFILE_FIELDS.website.safeParse(bad).success).toBe(false);
  });

  it("reads do-not-contact lines as an email or a domain", () => {
    expect(parseDoNotContact(" https://www.Acme.co.uk/about?x=1 ")).toBe("acme.co.uk");
    expect(parseDoNotContact("@acme.com")).toBe("acme.com");
    expect(parseDoNotContact("Sara@Acme.com")).toBe("sara@acme.com");
    // Blocking a public mailbox domain would silently block every prospect who uses it.
    for (const bad of ["gmail.com", "Acme Ltd", "sara@", "localhost"]) expect(parseDoNotContact(bad)).toBeNull();
  });

  it("knows which answers are still missing", () => {
    expect(Object.keys(missingAnswers({ name: "A", summary: " ", markets: [""] })).sort()).toEqual(["industries", "markets", "roles", "summary", "tone"]);
    expect(missingAnswers({}, "proof")).toEqual({});
  });
});
