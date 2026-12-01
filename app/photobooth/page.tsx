import type { Metadata } from "next";
import Photobooth from "@/components/Photobooth";
import SiteFooter from "@/components/SiteFooter";
import { og } from "@/lib/meta";
import { site } from "@/content/site";

export const metadata: Metadata = og({ title: `photobooth — ${site.title}`, description: "Step into a tiny online photobooth: four photos, printed as a halftone strip." });

export default function Page() {
  return (
    <main className="pb-page">
      <Photobooth />
      <SiteFooter back />
    </main>
  );
}
