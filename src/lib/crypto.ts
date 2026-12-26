import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { config } from "./env";

/**
 * AES-256-GCM for secrets at rest (OAuth refresh tokens).
 * Format: v1.<iv b64>.<tag b64>.<ciphertext b64> — the version prefix lets us rotate keys later.
 */
function key(): Buffer {
  const k = Buffer.from(config.encryptionKey(), "base64");
  if (k.length !== 32) throw new Error("ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  return k;
}

export function encrypt(plain: string, k: Buffer = key()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), ct.toString("base64")].join(".");
}

export function decrypt(payload: string, k: Buffer = key()): string {
  const [version, iv, tag, ct] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !ct) throw new Error("Unsupported ciphertext format");
  const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64")), decipher.final()]).toString("utf8");
}

/** A separate 32-byte key for one purpose, so a new feature doesn't need another env var. Rotating ENCRYPTION_KEY rotates it too. */
export function deriveKey(purpose: string): Buffer {
  return Buffer.from(hkdfSync("sha256", key(), "", purpose, 32));
}
