"use server";
import { PlanLimitError } from "@agency-saas/db";

import {
  OrganizationReadSchema,
  ScanScheduleInputSchema,
  SiteReadSchema,
} from "@agency-saas/contracts";
import { revalidatePath } from "next/cache";
import { requireCurrentSession } from "@/lib/current-session";
import { ScanScheduleError, setScanScheduleForSite } from "@/lib/scan-schedule";
import { OrganizationAccessError } from "@/lib/organization-site-service";
import { SiteVerificationError } from "@/lib/site-verification";

export type ScanScheduleActionState = {
  error: string | null;
  message: string | null;
};

const initialScanScheduleActionState: ScanScheduleActionState = {
  error: null,
  message: null,
};

function minuteOfDay(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string") {
    return null;
  }

  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }

  return hours * 60 + minutes;
}

function humanScheduleError(error: unknown): string {
  if (error instanceof PlanLimitError) return error.message;
  if (error instanceof SiteVerificationError) {
    switch (error.code) {
      case "dns-unavailable":
        return "Le DNS ne répond pas pour le moment. La preuve existante n’a pas été annulée ; réessayez plus tard.";
      case "dns-record-not-found":
        return "Le TXT de propriété est absent ou différent. Revérifiez le domaine avant de continuer.";
      case "ownership-reverification-required":
        return "La preuve de propriété doit être renouvelée. Ouvrez la vérification DNS du site.";
    }
  }
  if (error instanceof OrganizationAccessError) {
    return "Vous n’êtes pas autorisé à modifier cette planification.";
  }

  if (error instanceof ScanScheduleError) {
    switch (error.code) {
      case "site-not-found":
        return "Site introuvable.";
      case "site-not-active":
        return "Le domaine doit être vérifié et actif avant d’activer la planification.";
    }
  }

  return "Impossible d’enregistrer la planification pour le moment.";
}

export async function updateScanScheduleAction(
  organizationId: string,
  siteId: string,
  _previousState: ScanScheduleActionState,
  formData: FormData,
): Promise<ScanScheduleActionState> {
  void _previousState;

  if (
    !OrganizationReadSchema.shape.id.safeParse(organizationId).success ||
    !SiteReadSchema.shape.id.safeParse(siteId).success
  ) {
    return { ...initialScanScheduleActionState, error: "Site invalide." };
  }

  const frequencyRaw = formData.get("frequency");
  const dayOfMonthRaw = formData.get("dayOfMonth");
  const parsed = ScanScheduleInputSchema.safeParse({
    enabled: formData.get("enabled") === "on",
    frequency: typeof frequencyRaw === "string" ? frequencyRaw : "weekly",
    dayOfWeek: Number(formData.get("dayOfWeek") ?? 1),
    dayOfMonth:
      typeof dayOfMonthRaw === "string" && dayOfMonthRaw
        ? Number(dayOfMonthRaw)
        : undefined,
    minuteOfDay: minuteOfDay(formData.get("time")),
    timeZone: formData.get("timeZone"),
  });

  if (!parsed.success) {
    return {
      ...initialScanScheduleActionState,
      error: "Vérifiez la fréquence, le jour, l’heure et le fuseau horaire.",
    };
  }

  const session = await requireCurrentSession();

  try {
    await setScanScheduleForSite(
      session.user.id,
      organizationId,
      siteId,
      parsed.data,
    );
  } catch (error) {
    return {
      ...initialScanScheduleActionState,
      error: humanScheduleError(error),
    };
  }

  revalidatePath(`/organizations/${organizationId}/sites/${siteId}`);

  const labels = {
    daily: "quotidienne",
    weekly: "hebdomadaire",
    monthly: "mensuelle",
  } as const;

  return {
    error: null,
    message: parsed.data.enabled
      ? `Planification ${labels[parsed.data.frequency]} enregistrée.`
      : "Planification automatique désactivée.",
  };
}
