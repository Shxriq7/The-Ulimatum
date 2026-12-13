import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { encrypt, decrypt } from "@/lib/crypto";

describe("crypto", () => {
  const key = randomBytes(32);
  it("round-trips", () => {
    const secret = "1//refresh-token-ünïcode";
    const ct = encrypt(secret, key);
    expect(ct.startsWith("v1.")).toBe(true);
    expect(ct).not.toContain(secret);
    expect(decrypt(ct, key)).toBe(secret);
  });
  it("rejects tampering", () => {
    const ct = encrypt("hello", key);
    const parts = ct.split(".");
    parts[3] = Buffer.from("evil").toString("base64");
    expect(() => decrypt(parts.join("."), key)).toThrow();
  });
  it("rejects the wrong key", () => {
    expect(() => decrypt(encrypt("hello", key), randomBytes(32))).toThrow();
  });
});
