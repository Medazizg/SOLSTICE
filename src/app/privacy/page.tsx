import type { Metadata } from "next";
import { LegalPage } from "@/components/site/LegalPage";

export const metadata: Metadata = { title: "Privacy policy — Solstice Residences", alternates: { canonical: "/privacy" } };

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy policy"
      sections={[
        { heading: "Who we are", token: "privacy_controller" },
        { heading: "What we collect", token: "privacy_data_collected" },
        { heading: "Why we use it", token: "privacy_purposes_and_legal_basis" },
        { heading: "Who we share it with", token: "privacy_recipients" },
        { heading: "How long we keep it", token: "privacy_retention" },
        { heading: "Your rights", token: "privacy_rights_and_contact" },
      ]}
    />
  );
}
