"use server";

import {
  OrganizationReadSchema,
  SiteReadSchema,
  UptimeMonitorUpdateSchema,
} from "@agency-saas/contracts";
import { revalidatePath } from "next/cache";
import { requireCurrentSession } from "@/lib/current-session";
import { OrganizationAccessError } from "@/lib/organization-site-service";
import {
  UptimeMonitorError,
  updateSiteAvailability,
} from "@/lib/uptime-monitor";

export type AvailabilityActionState = {
  error: string | null;
  message: string | null;
};

const initialState: AvailabilityActionState = { error: null, message: null };

function parseDateTime(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export async function updateAvailabilityAction(
  organizationId: string,
  siteId: string,
  _previous: AvailabilityActionState,
  formData: FormData,
): Promise<AvailabilityActionState> {
  void _previous;
  if (
    !OrganizationReadSchema.shape.id.safeParse(organizationId).success ||
    !SiteReadSchema.shape.id.safeParse(siteId).success
  ) {
    return { ...initialState, error: "Site invalide." };
  }

  const extraUrls = [1, 2, 3]
    .map((index) => formData.get(`extraUrl${index}`))
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);

  const parsed = UptimeMonitorUpdateSchema.safeParse({
    enabled: formData.get("enabled") === "on",
    intervalMinutes: Number(formData.get("intervalMinutes")),
    extraUrls,
    mutedUntil: parseDateTime(formData.get("mutedUntil")),
    maintenanceUntil: parseDateTime(formData.get("maintenanceUntil")),
  });
  if (!parsed.success) {
    return {
      ...initialState,
      error: "Vérifiez l’intervalle, les URL et les fenêtres de silence.",
    };
  }

  const session = await requireCurrentSession();
  try {
    await updateSiteAvailability(
      session.user.id,
      organizationId,
      siteId,
      parsed.data,
    );
  } catch (error) {
    if (error instanceof OrganizationAccessError) {
      return {
        ...initialState,
        error: "Vous n’êtes pas autorisé à modifier cette surveillance.",
      };
    }
    if (error instanceof UptimeMonitorError) {
      if (error.code === "site-not-verified") {
        return {
          ...initialState,
          error:
            "Le domaine doit être vérifié avant d’activer la disponibilité.",
        };
      }
      if (error.code === "invalid-url") {
        return {
          ...initialState,
          error:
            "Les URL supplémentaires doivent appartenir au domaine vérifié.",
        };
      }
    }
    return {
      ...initialState,
      error: "Impossible d’enregistrer la surveillance pour le moment.",
    };
  }

  revalidatePath(`/organizations/${organizationId}/sites/${siteId}`);
  return {
    error: null,
    message: parsed.data.enabled
      ? "Surveillance de disponibilité enregistrée."
      : "Surveillance de disponibilité désactivée.",
  };
}
