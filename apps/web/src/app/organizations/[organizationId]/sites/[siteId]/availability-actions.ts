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
import { parseDatetimeLocalToUtc } from "@/lib/datetime-local";

export type AvailabilityActionState = {
  error: string | null;
  message: string | null;
};

const initialState: AvailabilityActionState = { error: null, message: null };

function parseOffset(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || !/^-?\d+$/.test(value.trim())) return null;
  return Number(value);
}

function parseAvailabilityDateTime(
  value: FormDataEntryValue | null,
  offsetMinutes: number | null,
): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  if (offsetMinutes === null) return null;
  return parseDatetimeLocalToUtc(value, offsetMinutes);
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

  const offsetMinutes = parseOffset(formData.get("timezoneOffsetMinutes"));
  const mutedRaw = formData.get("mutedUntil");
  const maintenanceRaw = formData.get("maintenanceUntil");
  if (
    ((typeof mutedRaw === "string" && mutedRaw.trim()) ||
      (typeof maintenanceRaw === "string" && maintenanceRaw.trim())) &&
    offsetMinutes === null
  ) {
    return {
      ...initialState,
      error: "Le fuseau du navigateur est requis pour les fenêtres de silence.",
    };
  }

  const parsed = UptimeMonitorUpdateSchema.safeParse({
    enabled: formData.get("enabled") === "on",
    intervalMinutes: Number(formData.get("intervalMinutes")),
    extraUrls,
    mutedUntil: parseAvailabilityDateTime(mutedRaw, offsetMinutes),
    maintenanceUntil: parseAvailabilityDateTime(maintenanceRaw, offsetMinutes),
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
      if (error.code === "plan-limit" || error.code === "invalid-interval") {
        return {
          ...initialState,
          error:
            "L’intervalle ou le nombre d’URL dépasse les limites de votre offre.",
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
