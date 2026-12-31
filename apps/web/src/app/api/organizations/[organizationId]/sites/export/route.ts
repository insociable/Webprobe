import { OrganizationReadSchema } from "@agency-saas/contracts";
import { getCurrentSession } from "@/lib/current-session";
import { csvSeparatorFromParam } from "@/lib/csv";
import { exportOrganizationSitesCsv } from "@/lib/csv-export";
import { OrganizationAccessError } from "@/lib/organization-site-service";

type RouteContext = {
  params: Promise<{ organizationId: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const session = await getCurrentSession();
  if (!session) {
    return new Response(null, { status: 401 });
  }

  const { organizationId } = await context.params;
  if (!OrganizationReadSchema.shape.id.safeParse(organizationId).success) {
    return new Response(null, { status: 404 });
  }

  const separator = csvSeparatorFromParam(
    new URL(request.url).searchParams.get("separateur"),
  );

  try {
    const exported = await exportOrganizationSitesCsv({
      userId: session.user.id,
      organizationId,
      separator,
    });
    return new Response(exported.body, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${exported.filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof OrganizationAccessError) {
      return new Response(null, { status: 404 });
    }
    throw error;
  }
}
