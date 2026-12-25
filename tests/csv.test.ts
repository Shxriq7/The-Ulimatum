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
