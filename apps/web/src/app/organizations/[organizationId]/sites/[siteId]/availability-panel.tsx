"use client";

import { useActionState } from "react";
import {
  formatUtcToDatetimeLocal,
  timezoneOffsetForDatetimeLocal,
} from "@/lib/datetime-local";
import { UptimeSparkline } from "@/components/uptime-sparkline";
import {
  updateAvailabilityAction,
  type AvailabilityActionState,
} from "./availability-actions";

const initialState: AvailabilityActionState = { error: null, message: null };

type IncidentView = {
  id: string;
  status: string;
  openedAt: string;
  closedAt: string | null;
  lastErrorKind: string | null;
  lastStatusCode: number | null;
};

type AvailabilityPanelProps = {
  organizationId: string;
  siteId: string;
  canManage: boolean;
  ownershipCurrent: boolean;
  allowedIntervals: number[];
  maxExtraUrls: number;
  planMinIntervalMinutes: number;
  monitor: {
    enabled: boolean;
    intervalMinutes: number;
    extraUrls: string[];
    currentStatus: string;
    lastCheckAt: string | null;
    lastDurationMs: number | null;
    lastStatusCode: number | null;
    lastTlsDaysRemaining: number | null;
    lastFinalUrl: string | null;
    mutedUntil: string | null;
    maintenanceUntil: string | null;
  } | null;
  uptime24h: number | null;
  uptime7d: number | null;
  uptime30d: number | null;
  avgResponseMs: number | null;
  sparkline: number[];
  incidents: IncidentView[];
};

function statusLabel(status: string | undefined): string {
  if (status === "up") return "Disponible";
  if (status === "down") return "Indisponible";
  if (status === "paused") return "En pause";
  return "En attente";
}

function formatPercent(value: number | null): string {
  return value === null ? "—" : `${value.toLocaleString("fr-FR")} %`;
}

export function AvailabilityPanel(props: AvailabilityPanelProps) {
  const action = updateAvailabilityAction.bind(
    null,
    props.organizationId,
    props.siteId,
  );
  const [state, formAction, pending] = useActionState(action, initialState);
  const extra = props.monitor?.extraUrls ?? [];
  const mutedDefault = formatUtcToDatetimeLocal(
    props.monitor?.mutedUntil ?? null,
    typeof window === "undefined" ? 0 : new Date().getTimezoneOffset(),
  );
  const maintenanceDefault = formatUtcToDatetimeLocal(
    props.monitor?.maintenanceUntil ?? null,
    typeof window === "undefined" ? 0 : new Date().getTimezoneOffset(),
  );
  const offsetMinutes =
    typeof window === "undefined"
      ? 0
      : timezoneOffsetForDatetimeLocal(
          mutedDefault || maintenanceDefault || "",
        );

  return (
    <section
      id="disponibilite"
      className="scroll-mt-24 border-t border-[#242d40] pt-9"
    >
      <div className="mb-6">
        <p className="font-mono text-xs uppercase tracking-[0.14em] text-[#647188]">
          Disponibilité
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-[-0.03em]">
          Surveillance légère
        </h2>
        <p className="mt-2 max-w-2xl text-base leading-6 text-[#6f7b91]">
          Contrôle HTTP(S) fréquent de la page d’accueil, distinct des scans
          hebdomadaires. Un incident s’ouvre après plusieurs échecs confirmés.
          Votre offre autorise un intervalle minimal de{" "}
          {props.planMinIntervalMinutes} min
          {props.maxExtraUrls === 0
            ? " et la page d’accueil uniquement."
            : ` et jusqu’à ${props.maxExtraUrls} URL supplémentaires.`}
        </p>
      </div>

      {!props.ownershipCurrent ? (
        <p className="am-panel p-5 text-[#9aa6ba]">
          Vérifiez le domaine pour activer les contrôles de disponibilité.
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="am-panel-soft p-4">
              <p className="text-xs uppercase tracking-[0.12em] text-white/35">
                État
              </p>
              <p className="mt-2 text-xl font-semibold">
                {statusLabel(props.monitor?.currentStatus)}
              </p>
            </div>
            <div className="am-panel-soft p-4">
              <p className="text-xs uppercase tracking-[0.12em] text-white/35">
                Uptime 24 h
              </p>
              <p className="mt-2 text-xl font-semibold">
                {formatPercent(props.uptime24h)}
              </p>
            </div>
            <div className="am-panel-soft p-4">
              <p className="text-xs uppercase tracking-[0.12em] text-white/35">
                Uptime 7 j / 30 j
              </p>
              <p className="mt-2 text-xl font-semibold">
                {formatPercent(props.uptime7d)} ·{" "}
                {formatPercent(props.uptime30d)}
              </p>
            </div>
            <div className="am-panel-soft p-4">
              <p className="text-xs uppercase tracking-[0.12em] text-white/35">
                Temps de réponse
              </p>
              <p className="mt-2 text-xl font-semibold">
                {props.avgResponseMs === null
                  ? "—"
                  : `${props.avgResponseMs} ms`}
              </p>
            </div>
          </div>

          <div className="mt-5">
            <UptimeSparkline values={props.sparkline} />
          </div>

          <div className="mt-6">
            <h3 className="font-semibold">Incidents récents</h3>
            {props.incidents.length === 0 ? (
              <p className="mt-2 text-sm text-[#7f8a9f]">Aucun incident.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[#242d40] border-y border-[#242d40]">
                {props.incidents.map((incident) => (
                  <li key={incident.id} className="py-3 text-sm">
                    <p className="font-medium">
                      {incident.status === "open" ? "Ouvert" : "Clos"} ·{" "}
                      {new Date(incident.openedAt).toLocaleString("fr-FR")}
                    </p>
                    <p className="text-[#7f8a9f]">
                      {incident.lastStatusCode
                        ? `HTTP ${incident.lastStatusCode}`
                        : (incident.lastErrorKind ?? "échec")}
                      {incident.closedAt
                        ? ` · rétabli ${new Date(incident.closedAt).toLocaleString("fr-FR")}`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {props.canManage ? (
            <form action={formAction} className="am-panel mt-6 grid gap-4 p-5">
              <input
                type="hidden"
                name="timezoneOffsetMinutes"
                value={String(offsetMinutes)}
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={props.monitor?.enabled ?? true}
                />
                Activer les contrôles de disponibilité
              </label>
              <label className="grid gap-1 text-sm">
                Intervalle
                <select
                  name="intervalMinutes"
                  defaultValue={props.monitor?.intervalMinutes ?? 5}
                  className="rounded-md border border-[#303a50] bg-[#0d121d] px-3 py-2"
                >
                  {props.allowedIntervals.map((value) => (
                    <option key={value} value={value}>
                      {value} min
                    </option>
                  ))}
                </select>
              </label>
              {Array.from({ length: props.maxExtraUrls }, (_, index) => (
                <label key={index + 1} className="grid gap-1 text-sm">
                  URL supplémentaire {index + 1}
                  <input
                    name={`extraUrl${index + 1}`}
                    defaultValue={extra[index] ?? ""}
                    className="rounded-md border border-[#303a50] bg-[#0d121d] px-3 py-2"
                    placeholder="https://"
                  />
                </label>
              ))}
              <label className="grid gap-1 text-sm">
                Silence jusqu’à
                <input
                  type="datetime-local"
                  name="mutedUntil"
                  defaultValue={mutedDefault}
                  onChange={(event) => {
                    const form = event.currentTarget.form;
                    const offset = form?.elements.namedItem(
                      "timezoneOffsetMinutes",
                    );
                    if (offset instanceof HTMLInputElement) {
                      offset.value = String(
                        timezoneOffsetForDatetimeLocal(
                          event.currentTarget.value,
                        ),
                      );
                    }
                  }}
                  className="rounded-md border border-[#303a50] bg-[#0d121d] px-3 py-2"
                />
              </label>
              <label className="grid gap-1 text-sm">
                Maintenance jusqu’à
                <input
                  type="datetime-local"
                  name="maintenanceUntil"
                  defaultValue={maintenanceDefault}
                  onChange={(event) => {
                    const form = event.currentTarget.form;
                    const offset = form?.elements.namedItem(
                      "timezoneOffsetMinutes",
                    );
                    if (offset instanceof HTMLInputElement) {
                      offset.value = String(
                        timezoneOffsetForDatetimeLocal(
                          event.currentTarget.value,
                        ),
                      );
                    }
                  }}
                  className="rounded-md border border-[#303a50] bg-[#0d121d] px-3 py-2"
                />
              </label>
              {state.error ? (
                <p role="alert" className="text-sm text-amber-200">
                  {state.error}
                </p>
              ) : null}
              {state.message ? (
                <p role="status" className="text-sm text-[#51d3a5]">
                  {state.message}
                </p>
              ) : null}
              <button
                type="submit"
                className="am-button-primary w-fit"
                disabled={pending}
              >
                Enregistrer
              </button>
            </form>
          ) : (
            <p className="mt-4 text-sm text-[#7f8a9f]">
              Les membres peuvent consulter l’état. Seuls les propriétaires et
              administrateurs modifient l’intervalle.
            </p>
          )}
        </>
      )}
    </section>
  );
}
