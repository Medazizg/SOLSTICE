import type { Metadata } from "next";
import { LegalPage } from "@/components/site/LegalPage";

export const metadata: Metadata = { title: "Terms of use — Solstice Residences", alternates: { canonical: "/terms" } };

export default function Terms() {
  return (
    <LegalPage
      title="Terms of use"
      sections={[
        { heading: "About this website", token: "terms_scope" },
        { heading: "Indicative information", token: "terms_offplan_disclaimer" },
        { heading: "Intellectual property", token: "terms_ip" },
        { heading: "Liability", token: "terms_liability" },
        { heading: "Governing law", token: "terms_governing_law" },
      ]}
    />
  );
}
