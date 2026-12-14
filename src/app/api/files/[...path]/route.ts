import { getSession } from "@/lib/auth";
import { readPhoto } from "@/lib/storage";

export async function GET(_: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const s = await getSession();
  if (!s) return new Response("Not logged in", { status: 401 });
  const rel = (await params).path.join("/");
  const file = await readPhoto(s.org.id, rel);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.data), {
    headers: { "content-type": file.type, "cache-control": "private, max-age=86400" },
  });
}
