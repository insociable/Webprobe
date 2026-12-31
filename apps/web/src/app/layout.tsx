import type { Metadata } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import "./globals.css";

const siteTitle =
  "WebProbe — audit, monitoring et analyse technique de sites web";
const siteDescription =
  "Repérez les liens cassés, suivez les performances et vérifiez vos corrections. Premier audit gratuit pour votre site ou ceux de vos clients.";

export const metadata: Metadata = {
  metadataBase: new URL("https://webprobe.fr"),
  title: siteTitle,
  description: siteDescription,
  applicationName: "WebProbe",
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    url: "https://webprobe.fr/",
    siteName: "WebProbe",
    type: "website",
    locale: "fr_FR",
    images: [
      {
        url: "/og/webprobe-share.png?v=2",
        width: 1200,
        height: 630,
        alt: "WebProbe — audit, monitoring, sécurité, performances et SEO",
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/og/webprobe-share.png?v=2"],
  },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
  },
};

const themeBootstrap = [
  "(function(){",
  'var key="agency-monitor-theme";',
  "var stored=null;",
  "try{stored=localStorage.getItem(key);}catch(e){}",
  'var theme=stored==="light"||stored==="dark"?stored:',
  'window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";',
  "document.documentElement.dataset.theme=theme;",
  "document.documentElement.style.colorScheme=theme;",
  "})();",
].join("");

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: themeBootstrap }}
        />
      </head>
      <body>
        <a className="am-skip-link" href="#contenu-principal">
          Aller au contenu principal
        </a>
        {children}
      </body>
    </html>
  );
}
