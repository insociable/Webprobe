import { getCurrentSession } from "@/lib/current-session";
import { exportAccountData } from "@/lib/account-rights";

export async function GET() {
  const session = await getCurrentSession();
  if (!session) {
    return new Response(null, { status: 401 });
  }

  const payload = await exportAccountData(session.user.id);
  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="webprobe-export.json"',
      "Cache-Control": "private, no-store",
    },
  });
}
