"use server";

import { redirect } from "next/navigation";
import { OrganizationReadSchema } from "@agency-saas/contracts";
import { billingConfig } from "@/lib/billing-config";
import { openBilling } from "@/lib/billing";
import { requireCurrentSession } from "@/lib/current-session";

export async function billingAction(data: FormData) {
  const { user } = await requireCurrentSession();
  const org = OrganizationReadSchema.shape.id.safeParse(
    data.get("organizationId"),
  );
  const config = billingConfig();
  if (!config || !org.success) redirect("/abonnement?etat=indisponible");
  let url;
  try {
    url = await openBilling(user, org.data, config);
  } catch {
    redirect("/abonnement?etat=indisponible");
  }
  redirect(url);
}
