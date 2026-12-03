import type { Metadata, Viewport } from "next";
import "@fontsource/anton";
import "@fontsource/baskervville/400.css";
import "@fontsource/baskervville/400-italic.css";
import "@fontsource/caveat-brush";
import "@fontsource/noto-serif-gurmukhi/500.css";
import "./globals.css";
import Nav from "@/components/Nav";
import { Analytics } from "@vercel/analytics/next";
import { site } from "@/content/site";

// viewport-fit=cover lets the photobooth use the whole iPhone screen, under the notch and home bar
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export const metadata: Metadata = {
  metadataBase: new URL("https://www.ramjeetsingh.com"),
  title: `${site.title} — product, UX & AI portfolio`,
  description: site.summary,
  openGraph: { type: "website", siteName: site.title, title: `${site.title} — product, UX & AI portfolio`, description: site.summary },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Nav />
        {children}
        {/* page views per page, so I can see which projects people open (no cookies) */}
        <Analytics />
      </body>
    </html>
  );
}
