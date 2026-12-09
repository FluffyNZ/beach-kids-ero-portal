import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

// Encrypts the Business Inbox's Google tokens before they're stored in
// inbox_connection. That table is already closed to signed-in browsers (row
// level security with no policies — only the server's service-role key can
// read it), so this is a second layer: even a copy of the table yields no
// usable Google sign-in without INBOX_TOKEN_ENCRYPTION_KEY.
//
// Requires INBOX_TOKEN_ENCRYPTION_KEY — a 32-byte key, base64-encoded
// (e.g. `openssl rand -base64 32`) — as a Vercel environment variable. Until
// it's set, connecting fails loudly rather than storing a token in plain
// text. Same AES-256-GCM scheme as src/lib/marketing/token-crypto.ts, with
// its own key so the two connections don't share a secret.

function getKey(): Buffer {
  const raw = process.env.INBOX_TOKEN_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error(
      "INBOX_TOKEN_ENCRYPTION_KEY is not set. Generate one with `node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"` and add it as a Vercel environment variable before connecting the Business Inbox."
    );
  }
  const key = Buffer.from(raw.trim(), "base64");
  if (key.length !== 32) {
    throw new Error("INBOX_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes (base64-encoded).");
  }
  return key;
}

/** AES-256-GCM, encoded as `iv:authTag:ciphertext` (all base64) in one
 * string so it fits a single text column. */
export function encryptToken(plaintext: string): string {
  const key = getKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString("base64"), authTag.toString("base64"), ciphertext.toString("base64")].join(":");
}

export function decryptToken(encoded: string): string {
  const key = getKey();
  const [ivB64, authTagB64, ciphertextB64] = encoded.split(":");
  if (!ivB64 || !authTagB64 || !ciphertextB64) {
    throw new Error("Stored token is not in the expected encrypted format.");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(authTagB64, "base64"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(ciphertextB64, "base64")), decipher.final()]);
  return plaintext.toString("utf8");
}

/** Null when INBOX_TOKEN_ENCRYPTION_KEY is usable; otherwise what's wrong,
 * for Settings → Business Inbox (never shows the key itself). */
export function tokenKeyProblem(): "missing" | "wrong_length" | null {
  const raw = process.env.INBOX_TOKEN_ENCRYPTION_KEY;
  if (!raw || !raw.trim()) return "missing";
  return Buffer.from(raw.trim(), "base64").length === 32 ? null : "wrong_length";
}
