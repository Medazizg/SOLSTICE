import type { Metadata } from "next";
import { SimplePage } from "@/components/site/SimplePage";

export const metadata: Metadata = { title: "Request received — Solstice Residences", robots: { index: false } };

/** Where the no-JavaScript booking form lands after a successful request. */
export default function Requested() {
  return (
    <SimplePage eyebrow="Request received" title="Thank you." cta={false}>
      <p>We&rsquo;ve received your request for a private appointment and will contact you by email to confirm the time.</p>
      <div className="mt-12 flex flex-wrap items-center gap-8">
        <a href="/" className="btn-primary">
          Explore in 3D <span className="arrow" aria-hidden>→</span>
        </a>
        <a href="/residences" className="link-u label text-plum">
          Back to residences
        </a>
      </div>
    </SimplePage>
  );
}
