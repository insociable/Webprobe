import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReportPlainSummary } from "./report-plain-summary";

describe("ReportPlainSummary", () => {
  it("explains urgent findings without claiming a certification", () => {
    const html = renderToStaticMarkup(
      <ReportPlainSummary highOrCritical={2} total={5} />,
    );
    expect(html).toContain("2 points à traiter en priorité");
    expect(html).toContain("n’est pas un test");
    expect(html).toContain("certification de sécurité");
  });

  it("says when nothing urgent was observed", () => {
    const html = renderToStaticMarkup(
      <ReportPlainSummary highOrCritical={0} total={1} />,
    );
    expect(html).toContain("Aucun point urgent");
  });
});
