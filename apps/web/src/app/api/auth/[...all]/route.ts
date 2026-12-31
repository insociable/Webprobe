import { auth } from "@/lib/auth";
import { withTrustedClientIp } from "@/lib/client-ip";
import { toNextJsHandler } from "better-auth/next-js";

const handler = toNextJsHandler(auth);

export async function GET(request: Request) {
  return handler.GET(withTrustedClientIp(request));
}

export async function POST(request: Request) {
  return handler.POST(withTrustedClientIp(request));
}
