/** Small RFC 4180 CSV parser (quotes, escaped quotes, CRLF). Returns rows of header→value. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === "," || c === ";" || c === "\t") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map(normalizeHeader);
  return rows.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])));
}

const ALIASES: Record<string, string> = {
  email: "email", emailaddress: "email", mail: "email", workemail: "email",
  firstname: "firstName", first: "firstName", givenname: "firstName", name: "fullName", fullname: "fullName", contactname: "fullName",
  lastname: "lastName", last: "lastName", surname: "lastName",
  title: "title", jobtitle: "title", position: "title", role: "title", designation: "title",
  company: "company", companyname: "company", organization: "company", organisation: "company", business: "company",
  website: "website", domain: "website", url: "website", companywebsite: "website",
  linkedin: "linkedinUrl", linkedinurl: "linkedinUrl", linkedinprofile: "linkedinUrl",
  industry: "industry", sector: "industry",
  city: "city", country: "country", location: "city",
  size: "sizeRange", companysize: "sizeRange", employees: "sizeRange",
  notes: "notes", note: "notes", comments: "notes",
};

function normalizeHeader(h: string) {
  const k = h.toLowerCase().replace(/[^a-z0-9]/g, "");
  // Ready-written emails: subject1/body1, email1subject/email1body, step1body ...
  const a = k.match(/^(?:email|step)?(\d)(subject|body)$/);
  if (a) return `${a[2]}${a[1]}`;
  const b = k.match(/^(?:email|step)?(subject|body)(\d)$/);
  if (b) return `${b[1]}${b[2]}`;
  return ALIASES[k] ?? k;
}

/** Pull subject1/body1 ... subject9/body9 out of a parsed row. Steps without a body are skipped. */
export function preparedEmailsFrom(row: Record<string, string>): { step: number; subject: string; body: string }[] {
  const out: { step: number; subject: string; body: string }[] = [];
  for (let n = 1; n <= 9; n++) {
    const body = row[`body${n}`]?.trim();
    if (!body) continue;
    out.push({ step: n, subject: row[`subject${n}`]?.trim() ?? "", body: body.replace(/\\n/g, "\n") });
  }
  return out;
}

export function domainFrom(website?: string, email?: string): string | null {
  const raw = website?.trim();
  if (raw) {
    try {
      return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/^www\./, "").toLowerCase();
    } catch {
      /* fall through */
    }
  }
  const d = email?.split("@")[1]?.toLowerCase();
  const free = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "live.com", "aol.com", "proton.me", "protonmail.com"];
  return d && !free.includes(d) ? d : null;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
