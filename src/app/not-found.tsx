import type { Metadata } from "next";
import { SimplePage } from "@/components/site/SimplePage";

export const metadata: Metadata = { title: "Page not found — Solstice Residences", robots: { index: false } };

/** Branded 404 for every unknown URL. */
export default function NotFound() {
  return (
    <SimplePage
      eyebrow="404 · Page not found"
      title={
        <>
          This floor hasn&rsquo;t been <em className="italic">built</em> yet.
        </>
      }
    >
      <p>The page you were looking for doesn&rsquo;t exist, or has moved. Everything about the tower is a step away.</p>
      <div className="mt-12 flex flex-wrap items-center gap-x-8 gap-y-5">
        <a href="/residences" className="btn-primary">
          The residences <span className="arrow" aria-hidden>→</span>
        </a>
        <a href="/availability" className="link-u label text-plum">
          Availability
        </a>
        <a href="/" className="link-u label text-plum">
          Explore in 3D
        </a>
      </div>
    </SimplePage>
  );
}
