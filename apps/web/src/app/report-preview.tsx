"use client";

import Link from "next/link";
import { useState } from "react";
import { reportExamples, timeline } from "./report-examples";

export function ReportPreview() {
  const [selected, select] = useState(reportExamples[0]);
  return (
    <article
      className="am-panel min-w-0 p-5 sm:p-8"
      id="exemples"
      tabIndex={-1}
      aria-label="Exemples de suivi"
    >
      <p className="am-kicker">Exemple fictif • Novembre</p>
      <div
        role="group"
        aria-label="Choisir un profil"
        className="mt-4 flex flex-wrap gap-2"
      >
        {reportExamples.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={selected.id === item.id}
            className="cursor-pointer rounded-full border border-[var(--line-strong)] px-3 py-2 text-sm font-medium aria-pressed:border-[var(--accent-strong)] aria-pressed:bg-[var(--surface-3)] aria-pressed:font-bold"
            onClick={() => select(item)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h2 className="mt-5 text-2xl font-semibold tracking-tight">
          {selected.title}
        </h2>
        <p className="my-3 text-sm text-[var(--muted-strong)]">
          {selected.domain}
        </p>
        <ol className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
          {timeline(selected).map((row) => (
            <li
              key={row.date}
              className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 py-3 sm:grid-cols-[auto_1fr_auto]"
            >
              <span className="font-mono text-xs text-[var(--muted-strong)]">
                {row.date}
              </span>
              <div className="min-w-0">
                <span className="font-semibold">{row.state}</span>
                <code className="block break-words text-xs text-[var(--muted-strong)]">
                  {row.value}
                </code>
              </div>
              <span
                className={
                  "col-start-2 text-sm font-semibold sm:col-start-auto " +
                  (row.issue ? "wp-error" : "wp-good")
                }
              >
                {row.signal}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <Link
        href={"/exemple?profil=" + selected.id}
        className="mt-5 inline-block text-sm font-semibold underline underline-offset-4"
      >
        Lire le bilan complet →
      </Link>
    </article>
  );
}
