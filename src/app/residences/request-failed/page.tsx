import type { Metadata } from "next";
import { Ph } from "@/components/site/Ph";
import { SimplePage } from "@/components/site/SimplePage";

export const metadata: Metadata = { title: "Request not sent — Solstice Residences", robots: { index: false } };

const COPY: Record<string, string> = {
  invalid: "Some details were missing or incomplete, so your request wasn’t sent.",
  not_configured: "Online booking isn’t connected yet, so your request wasn’t sent.",
  upstream: "Something went wrong on our side, so your request wasn’t sent.",
  bad_request: "Your request couldn’t be read, so it wasn’t sent.",
};

/** Where the no-JavaScript booking form lands when a request fails. */
export default async function RequestFailed({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  // Static export (build:static) has no request to read: show the generic message.
  const { reason } = process.env.STATIC_EXPORT ? {} as { reason?: string } : await searchParams;
  return (
    <SimplePage eyebrow="Request not sent" title="Let’s try that again." cta={false}>
      <p>{COPY[reason ?? ""] ?? COPY.upstream}</p>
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
