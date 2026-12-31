"use server";

import {
  NotificationChannelCreateSchema,
  OrganizationReadSchema,
} from "@agency-saas/contracts";
import { revalidatePath } from "next/cache";
import { requireCurrentSession } from "@/lib/current-session";
import {
  createNotificationChannel,
  deleteNotificationChannel,
  enqueueChannelTest,
  NotificationChannelError,
} from "@/lib/notification-channels";
import { OrganizationAccessError } from "@/lib/organization-site-service";

export type ChannelActionState = {
  error: string | null;
  message: string | null;
  hmacSecretOnce: string | null;
};

const initialState: ChannelActionState = {
  error: null,
  message: null,
  hmacSecretOnce: null,
};

function checked(formData: FormData, name: string): boolean {
  return formData.get(name) === "on";
}

export async function createChannelAction(
  organizationId: string,
  _previous: ChannelActionState,
  formData: FormData,
): Promise<ChannelActionState> {
  void _previous;
  if (!OrganizationReadSchema.shape.id.safeParse(organizationId).success) {
    return { ...initialState, error: "Organisation invalide." };
  }

  const memberIds = formData
    .getAll("emailMemberUserIds")
    .filter((value): value is string => typeof value === "string");

  const parsed = NotificationChannelCreateSchema.safeParse({
    kind: formData.get("kind"),
    name: formData.get("name"),
    destinationUrl:
      typeof formData.get("destinationUrl") === "string" &&
      String(formData.get("destinationUrl")).trim()
        ? String(formData.get("destinationUrl")).trim()
        : undefined,
    emailMemberUserIds: memberIds,
    alertIncidentOpen: checked(formData, "alertIncidentOpen"),
    alertIncidentClose: checked(formData, "alertIncidentClose"),
    alertTlsExpiry: checked(formData, "alertTlsExpiry"),
    alertScanScoreDrop: checked(formData, "alertScanScoreDrop"),
  });
  if (!parsed.success) {
    return {
      ...initialState,
      error: "Vérifiez le type, le nom et la destination.",
    };
  }

  const session = await requireCurrentSession();
  try {
    const created = await createNotificationChannel(
      session.user.id,
      organizationId,
      parsed.data,
    );
    revalidatePath(`/organizations/${organizationId}/alertes`);
    return {
      error: null,
      message:
        "Canal enregistré. L’URL n’est plus affichée en clair après enregistrement.",
      hmacSecretOnce: created.hmacSecretOnce,
    };
  } catch (error) {
    if (error instanceof OrganizationAccessError) {
      return {
        ...initialState,
        error: "Vous n’êtes pas autorisé à gérer les canaux.",
      };
    }
    if (error instanceof NotificationChannelError) {
      return {
        ...initialState,
        error:
          error.code === "invalid-destination"
            ? "La destination est invalide ou n’est pas une URL publique autorisée."
            : "Impossible d’enregistrer ce canal.",
      };
    }
    return { ...initialState, error: "Impossible d’enregistrer ce canal." };
  }
}

export async function deleteChannelAction(
  organizationId: string,
  channelId: string,
): Promise<void> {
  const session = await requireCurrentSession();
  await deleteNotificationChannel(session.user.id, organizationId, channelId);
  revalidatePath(`/organizations/${organizationId}/alertes`);
}

export async function testChannelAction(
  organizationId: string,
  channelId: string,
): Promise<void> {
  const session = await requireCurrentSession();
  await enqueueChannelTest(session.user.id, organizationId, channelId);
  revalidatePath(`/organizations/${organizationId}/alertes`);
}
