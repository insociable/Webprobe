export function ReportPlainSummary({
  highOrCritical,
  total,
}: {
  highOrCritical: number;
  total: number;
}) {
  const lead =
    highOrCritical > 0
      ? `${highOrCritical} point${highOrCritical > 1 ? "s" : ""} à traiter en priorité. Un client peut être bloqué, ou ne pas trouver une information importante.`
      : total > 0
        ? "Aucun point urgent n’a été vu. Quelques améliorations restent possibles."
        : "Aucun problème n’a été relevé sur les pages observées.";

  return (
    <section
      aria-labelledby="report-plain-summary-title"
      className="border-b border-[#242d40] py-8"
    >
      <p className="am-kicker">En clair</p>
      <h2
        id="report-plain-summary-title"
        className="mt-3 text-2xl font-semibold tracking-[-0.03em]"
      >
        Ce que ce rapport dit de votre site
      </h2>
      <p className="mt-4 max-w-3xl leading-7 text-[#c5cedd]">{lead}</p>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-[#8f9aaf]">
        WebProbe observe les pages publiques. Ce rapport n’est pas un test
        d’intrusion, ni une certification de sécurité, ni une preuve que le site
        est sans faille. Le détail technique suit plus bas.
      </p>
    </section>
  );
}
