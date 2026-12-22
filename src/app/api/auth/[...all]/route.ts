import { auth, publicAuthPaths } from "@/server/auth";

export async function POST(request: Request) {
  if (!publicAuthPaths.has(new URL(request.url).pathname)) return new Response("Not found", { status: 404 });
  return auth().handler(request);
}
