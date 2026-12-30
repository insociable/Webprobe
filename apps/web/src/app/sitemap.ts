import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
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
