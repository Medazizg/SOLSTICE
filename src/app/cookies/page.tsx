import type { Metadata } from "next";
import { LegalPage } from "@/components/site/LegalPage";

export const metadata: Metadata = { title: "Cookie policy — Solstice Residences", alternates: { canonical: "/cookies" } };

export default function Cookies() {
  return (
    <LegalPage
      title="Cookie policy"
      sections={[
        { heading: "What we store on your device", token: "cookies_inventory" },
        { heading: "Why", token: "cookies_purposes" },
        { heading: "Your choices", token: "cookies_choices" },
      ]}
    />
  );
}
