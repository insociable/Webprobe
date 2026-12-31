import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReportCoverageDetails } from "./report-coverage-details";

describe("report coverage details", () => {
  it("shows the time-budget stop and page failures in French", () => {
    const html = renderToStaticMarkup(
      <ReportCoverageDetails
        summary={{
          scannerV2: {
            crawl: {
              timeBudgetReached: true,
              pageFailures: [
                {
                  url: "https://example.com/missing",
                  failureReason: "http-4xx",
                  statusCode: 404,
                },
              ],
            },
            completeness: {
              crawl: { status: "partial" },
              network: { status: "complete" },
              performance: { status: "complete" },
              seo: { status: "complete" },
            },
          },
        }}
      />,
    );
    expect(html).toContain("Le budget de durée du scan a été atteint");
    expect(html).toContain("Pages en échec");
    expect(html).toContain("Erreur HTTP 4xx");
    expect(html).toContain("https://example.com/missing");
  });

  it("explains a start page that exceeded the size limit", () => {
    const html = renderToStaticMarkup(
      <ReportCoverageDetails
        summary={{
          scannerV2: {
            crawl: {
              startDocumentTooLarge: true,
              pageFailures: [
                {
                  url: "https://example.com/",
                  failureReason: "too-large",
                  statusCode: null,
                },
              ],
            },
          },
        }}
      />,
    );
    expect(html).toContain(
      "La page de départ dépasse la taille maximale autorisée",
    );
    expect(html).toContain("Page trop volumineuse");
  });
});
