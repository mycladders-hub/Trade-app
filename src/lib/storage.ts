import "server-only";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Photo storage. Local disk for development and single-server installs.
 * Swap these two functions for S3 / R2 when deploying to serverless hosting.
 */
const ROOT = path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR ?? "./uploads");

const ALLOWED: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
};

export async function savePhoto(orgId: string, file: File | null): Promise<string | null> {
  if (!file || file.size === 0) return null;
  const ext = ALLOWED[file.type];
  if (!ext) throw new Error("Photos must be JPEG, PNG, WebP or HEIC");
  if (file.size > 8 * 1024 * 1024) throw new Error("Photo is larger than 8 MB");
  const rel = path.join(orgId, `${crypto.randomUUID()}.${ext}`);
  const abs = path.join(ROOT, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, Buffer.from(await file.arrayBuffer()));
  return rel.split(path.sep).join("/");
}

export async function readPhoto(orgId: string, rel: string): Promise<{ data: Buffer; type: string } | null> {
  const abs = path.resolve(/*turbopackIgnore: true*/ ROOT, rel);
  // Only files inside this org's folder.
  if (!abs.startsWith(path.join(ROOT, orgId) + path.sep)) return null;
  try {
    const data = await fs.readFile(abs);
    const ext = path.extname(abs).slice(1);
    const type = Object.entries(ALLOWED).find(([, e]) => e === ext)?.[0] ?? "application/octet-stream";
    return { data, type };
  } catch {
    return null;
  }
}
