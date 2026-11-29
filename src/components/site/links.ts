/** Primary navigation for the flat pages. Every target is a real route or section. */
export const SITE_LINKS = [
  { label: "Residences", href: "/residences#residences" },
  { label: "Availability", href: "/availability" },
  { label: "Explore in 3D", href: "/" },
  { label: "Location", href: "/residences#location" },
  { label: "FAQ", href: "/residences#faq" },
] as const;

export const LEGAL_LINKS = [
  { label: "Privacy", href: "/privacy" },
  { label: "Terms", href: "/terms" },
  { label: "Cookies", href: "/cookies" },
] as const;
