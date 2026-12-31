import type { MetadataRoute } from "next";
import { legalPagesEnabled } from "../lib/legal-pages";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = [
    {
      url: "https://webprobe.fr/exemple",
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: "https://webprobe.fr/",
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: "https://webprobe.fr/robot",
      changeFrequency: "monthly",
      priority: 0.4,
    },
  ];

  if (!legalPagesEnabled()) {
    return pages;
  }

  return [
    ...pages,
    {
      url: "https://webprobe.fr/mentions-legales",
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: "https://webprobe.fr/confidentialite",
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: "https://webprobe.fr/cgu",
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}
