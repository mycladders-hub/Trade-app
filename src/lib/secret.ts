import crypto from "node:crypto";

function appSecret(): string {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 16) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("APP_SECRET must be set to a long random string in production");
    }
    return "dev-only-secret-do-not-use-in-production";
  }
  return s;
}

export function secretKeyBytes(): Uint8Array {
  return new TextEncoder().encode(appSecret());
}

function aesKey(): Buffer {
  return crypto.createHash("sha256").update("enc:" + appSecret()).digest();
}

/** Encrypt a string for storage (AES-256-GCM). */
export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", aesKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

export function decrypt(stored: string): string {
  const [iv, tag, data] = stored.split(".").map((p) => Buffer.from(p, "base64url"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", aesKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
