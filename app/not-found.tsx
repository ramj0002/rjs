import Link from "next/link";
import Flower from "@/components/Flower";

export const metadata = { title: "Page not found — Ram Jeet Singh" };

// shown for any link that doesn't lead anywhere (old Framer links, typos)
export default function NotFound() {
  return (
    <main className="nf">
      <span className="nf-flower" aria-hidden><Flower size={96} /></span>
      <h1 className="display">lost?</h1>
      <p>This page doesn&rsquo;t exist, or it moved when the site was rebuilt.</p>
      <div className="nf-links">
        <Link href="/" className="nf-go">back to work</Link>
        <Link href="/about/">about me</Link>
        <Link href="/photobooth/">photobooth</Link>
      </div>
    </main>
  );
}
