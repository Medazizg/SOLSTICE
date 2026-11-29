import type { Metadata } from "next";
import { Ph } from "@/components/site/Ph";
import { SimplePage } from "@/components/site/SimplePage";
import { Reason } from "./Reason";

export const metadata: Metadata = { title: "Request not sent — Solstice Residences", robots: { index: false } };

/** Where the no-JavaScript booking form lands when a request fails. */
export default function RequestFailed() {
  return (
    <SimplePage eyebrow="Request not sent" title="Let’s try that again." cta={false}>
      <Reason />
      <p className="mt-4">
        You can try again, or contact the sales gallery directly: <Ph>sales_phone</Ph> · <Ph>sales_email</Ph>.
      </p>
      <div className="mt-12 flex flex-wrap items-center gap-8">
        <a href="/residences#book" className="btn-primary">
          Try again <span className="arrow" aria-hidden>→</span>
        </a>
        <a href="/residences" className="link-u label text-plum">
          Back to residences
        </a>
      </div>
    </SimplePage>
  );
}
