/**
 * /residences — flat sales landing page (no 3D, no WebGL, no canvas). Prerendered at build time;
 * the only client code is the booking form and the scroll-reveal observer.
 *
 * Nothing here is invented: prices, sizes, dates, names, terms and policies are <Ph> placeholders
 * until the developer supplies them. Facts used as-is: 32 floors, 128 residences (four per
 * floor), one to four bedrooms, EUR, waterfront, ocean (lines A/B) and bay (lines C/D) aspects,
 * and the 3D explorer.
 */
import type { Metadata, Viewport } from "next";
import { getImageProps } from "next/image";
import { InView } from "@/components/site/InView";
import { Ph } from "@/components/site/Ph";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { BED_OPTIONS } from "@/lib/availability";
import { BookingForm } from "./BookingForm";

export const dynamic = "force-static";

const TITLE = "Solstice Residences — 128 waterfront residences, 32 floors";
const DESCRIPTION =
  "A pre-construction waterfront tower: 128 residences over 32 floors, one to four bedrooms. Explore every home in 3D and book a private sales-gallery appointment.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/residences" },
  openGraph: {
    type: "website",
    url: "/residences",
    siteName: "Solstice Residences",
    title: TITLE,
    description: DESCRIPTION,
    locale: "en_GB",
    images: [{ url: "/og/residences.jpg", width: 1200, height: 630, alt: "Solstice Residences tower on the water at dusk (artist's impression)" }],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og/residences.jpg"] },
};

export const viewport: Viewport = { themeColor: "#C9B4C6" };

const HERO_ALT = "Solstice Residences rising from the water at dusk, 32 floors of glass and terraces (artist's impression)";

function HeroImage() {
  const common = { alt: HERO_ALT, quality: 72, priority: true } as const;
  const desktop = getImageProps({ ...common, src: "/fallback/hero-landscape.webp", width: 1920, height: 1080, sizes: "(min-width: 1024px) 50vw, 100vw" }).props;
  const mobile = getImageProps({ ...common, src: "/fallback/hero-portrait.webp", width: 860, height: 1864, sizes: "100vw" }).props;
  return (
    <picture>
      <source media="(min-width: 1024px)" srcSet={desktop.srcSet} sizes={desktop.sizes} />
      <img {...mobile} alt={HERO_ALT} className="h-full w-full object-cover object-[50%_8%] lg:object-[63%_50%]" />
    </picture>
  );
}

const BENEFITS = [
  {
    title: "Four homes to a floor",
    body: <>128 residences across 32 floors means never more than four front doors on a landing — the privacy of a house, with the view of a tower.</>,
  },
  {
    title: "First choice, before it rises",
    body: (
      <>
        Reserving before construction means choosing your floor, your aspect and your layout while every one of them is still open. Prices from <Ph>price_from</Ph> EUR.
      </>
    ),
  },
  {
    title: "Walk it before it exists",
    body: (
      <>
        Every residence can be explored in 3D, room by room, from anywhere in the world.{" "}
        <a href="/" className="link-u text-plum">
          Open the explorer <span aria-hidden>→</span>
        </a>
      </>
    ),
  },
  {
    title: "Ocean or bay",
    body: <>Two aspects, both on the water. Lines A and B face the open ocean; lines C and D look across the bay.</>,
  },
];

const WORDS = ["One", "Two", "Three", "Four"];

const STEPS = [
  { title: "Explore", body: <>Browse every residence online, or walk through it in 3D before you travel.</> },
  {
    title: "Book",
    body: (
      <>
        Choose a time at the sales gallery in <Ph>city</Ph>. Your adviser prepares plans, views and pricing for the homes you shortlist.
      </>
    ),
  },
  {
    title: "Reserve",
    body: (
      <>
        Secure your residence: <Ph>reservation_terms</Ph>.
      </>
    ),
  },
  {
    title: "Complete",
    body: (
      <>
        Pay in stages — <Ph>payment_plan</Ph> — and receive your keys on completion, <Ph>completion_date</Ph>.
      </>
    ),
  },
];

const OBJECTIONS = [
  { q: "What if construction runs late?", a: <Ph>delay_protection</Ph> },
  { q: "Is my deposit protected?", a: <Ph>deposit_protection</Ph> },
  {
    q: "Who is building it?",
    a: (
      <>
        <Ph>developer</Ph>: <Ph>developer_track_record</Ph>. Architecture by <Ph>architect</Ph>.
      </>
    ),
  },
  {
    q: "I can’t travel to see it.",
    a: (
      <>
        Explore every residence in 3D, then speak to an adviser: <Ph>sales_phone</Ph> · <Ph>sales_email</Ph>.
      </>
    ),
  },
];

const FAQ = [
  {
    q: "How large are the residences?",
    a: (
      <>
        One to four bedrooms, from <Ph>sf_min</Ph> to <Ph>sf_max</Ph> sq ft. Every residence, with its floor and aspect, is in the{" "}
        <a href="/availability" className="link-u text-plum">
          availability list
        </a>
        .
      </>
    ),
  },
  {
    q: "What do the residences cost?",
    a: (
      <>
        Prices start at <Ph>price_from</Ph> EUR. <Ph>pricing_note</Ph>
      </>
    ),
  },
  { q: "When will the tower be completed?", a: <>Completion is scheduled for <Ph>completion_date</Ph>.</> },
  { q: "How does the payment plan work?", a: <Ph>payment_plan</Ph> },
  { q: "Can international buyers purchase?", a: <Ph>foreign_buyer_rules</Ph> },
  { q: "Is financing available?", a: <Ph>financing</Ph> },
  { q: "Can I rent out my residence?", a: <Ph>rental_policy</Ph> },
  {
    q: "Where is the sales gallery?",
    a: (
      <>
        <Ph>gallery_address</Ph>, open <Ph>gallery_hours</Ph>. Appointments are private and by booking.
      </>
    ),
  },
  {
    q: "Can I see a residence before I visit?",
    a: (
      <>
        Yes. Every residence can be explored in 3D, room by room, in the{" "}
        <a href="/" className="link-u text-plum">
          3D explorer
        </a>
        .
      </>
    ),
  },
];

const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "ApartmentComplex",
  name: "Solstice Residences",
  description: DESCRIPTION,
  numberOfAccommodationUnits: 128,
  url: "/residences",
};

/** Section heading block: brass eyebrow rule + label + serif title. */
function Heading({ id, eyebrow, children, invert = false }: { id: string; eyebrow: string; children: React.ReactNode; invert?: boolean }) {
  return (
    <div data-inview>
      <p className={`label flex items-center gap-4 ${invert ? "text-mist" : "text-plum-soft"}`}>
        <span aria-hidden className="h-px w-10 bg-brass" />
        {eyebrow}
      </p>
      <h2 id={id} className="mt-6 font-display text-[clamp(2.5rem,5.2vw,4.5rem)] font-light leading-[1.02] tracking-[-0.01em]">
        {children}
      </h2>
    </div>
  );
}

const WRAP = "mx-auto max-w-[88rem] px-4 sm:px-8 lg:px-14";

export default function ResidencesPage() {
  return (
    <div className="site">
      <a href="#main" className="label sr-only z-50 bg-plum px-5 py-3 text-paper focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to content
      </a>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
      <SiteHeader />

      <main id="main">
        {/* ── Hero ───────────────────────────────────────────────────────── */}
        <section aria-labelledby="hero-title" className={`${WRAP} grid items-center gap-8 pb-16 pt-4 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:pb-24 lg:pt-10`}>
          <div className="order-1">
            <p className="label flex flex-wrap items-center gap-x-4 gap-y-2 text-plum-soft">
              <span aria-hidden className="h-px w-10 bg-brass" />
              <span>
                Pre-construction · <Ph>city</Ph> waterfront
              </span>
            </p>
            <h1 id="hero-title" className="mt-5 font-display sm:mt-7 text-[clamp(3.25rem,8.4vw,7.25rem)] font-light leading-[0.94] tracking-[-0.015em]">
              Thirty-two floors above the <em className="italic">water.</em>
            </h1>
            <p className="mt-5 max-w-[34rem] text-[16px] sm:mt-7 leading-relaxed text-plum-soft sm:text-[18px]">
              128 residences, one to four bedrooms, designed by <Ph>architect</Ph>. Reserve before completion in <Ph>completion_date</Ph>, from{" "}
              <Ph>price_from</Ph> EUR.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-4 sm:mt-10">
              <a href="#book" className="btn-primary">
                Book a private viewing <span className="arrow" aria-hidden>→</span>
              </a>
              <a href="/" className="link-u label text-plum">
                Explore in 3D
              </a>
            </div>
            {/* The one proof signal above the fold */}
            <p className="mt-8 flex items-center gap-4 border-t border-plum/15 pt-5 text-[14px] sm:mt-12 sm:pt-6 text-plum-soft">
              <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-plum/25 font-display text-[15px] italic text-plum">
                D
              </span>
              <span>
                Developed by <Ph>developer</Ph> — <Ph>developer_track_record</Ph>
              </span>
            </p>
          </div>

          <figure className="relative order-2 overflow-hidden bg-[#9c7f93] shadow-[0_40px_80px_-40px_rgba(58,47,56,0.55)]">
            <div className="aspect-[4/5] lg:aspect-[5/6]">
              <HeroImage />
            </div>
            <figcaption className="glass-chip absolute bottom-4 left-4 flex flex-col gap-1 px-4 py-3 sm:bottom-6 sm:left-6">
              <span className="font-display text-[18px] leading-none text-plum">32 floors · 128 residences</span>
              <span className="label text-[10px] text-plum-soft">Artist&rsquo;s impression</span>
            </figcaption>
          </figure>
        </section>

        {/* ── Proof strip ────────────────────────────────────────────────── */}
        <section aria-label="Credentials" className="on-ink bg-ink text-bone">
          <dl className={`${WRAP} grid grid-cols-2 gap-y-10 py-12 lg:grid-cols-4 lg:py-14`}>
            {[
              { k: "Architect", v: <Ph>architect</Ph> },
              { k: "Developer", v: <Ph>developer</Ph> },
              { k: "Completion", v: <Ph>completion_date</Ph> },
              { k: "Residences", v: <>128 · 32 floors</> },
            ].map((x, i) => (
              <div key={x.k} className={`flex flex-col gap-3 pr-6 ${i > 0 ? "lg:border-l lg:border-bone/10 lg:pl-8" : ""}`}>
                <dt className="label text-mist">{x.k}</dt>
                <dd className="font-display text-[24px] font-light leading-tight sm:text-[28px]">{x.v}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* ── Benefits ───────────────────────────────────────────────────── */}
        <section aria-labelledby="why-title" className={`${WRAP} py-24 lg:py-36`}>
          <div className="grid gap-14 lg:grid-cols-[0.9fr_1.1fr] lg:gap-24">
            <div className="lg:sticky lg:top-12 lg:self-start">
              <Heading id="why-title" eyebrow="Why now">
                First choice, before the first floor rises.
              </Heading>
            </div>
            <ol className="grid gap-px bg-plum/10 sm:grid-cols-2">
              {BENEFITS.map((b, i) => (
                <li key={b.title} data-inview style={{ ["--d" as string]: `${i * 70}ms` }} className="flex flex-col gap-5 bg-paper/70 p-8 lg:p-10">
                  <span className="font-display text-[15px] italic text-mauve-deep">0{i + 1}</span>
                  <h3 className="font-display text-[30px] font-light leading-[1.1]">{b.title}</h3>
                  <p className="text-[15px] leading-relaxed text-plum-soft">{b.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ── The residences (features) ──────────────────────────────────── */}
        <section id="residences" aria-labelledby="res-title" className="scroll-mt-6 bg-paper/60 py-24 lg:py-36">
          <div className={WRAP}>
            <div className="grid items-end gap-8 lg:grid-cols-2">
              <Heading id="res-title" eyebrow="The residences">
                One to four bedrooms.
              </Heading>
              <p data-inview className="max-w-md text-[16px] leading-relaxed text-plum-soft lg:justify-self-end">
                Four layouts on every floor, each with its own terrace and a choice of ocean or bay. Sizes and prices for each layout are confirmed at your appointment.
              </p>
            </div>

            <ul className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n, i) => {
                const listed = BED_OPTIONS.includes(n);
                return (
                  <li key={n} data-inview style={{ ["--d" as string]: `${i * 70}ms` }} className="group flex flex-col border border-plum/12 bg-paper p-7 shadow-[0_24px_48px_-36px_rgba(58,47,56,0.5)]">
                    <span aria-hidden className="font-display text-[88px] font-light italic leading-[0.8] text-mauve">
                      {n}
                    </span>
                    <h3 className="mt-6 font-display text-[28px] font-light leading-none">
                      {WORDS[n - 1]} bedroom{n > 1 ? "s" : ""}
                    </h3>
                    <dl className="mt-6 flex flex-col divide-y divide-plum/10 border-y border-plum/10 text-[14px]">
                      <div className="flex justify-between gap-4 py-3">
                        <dt className="text-plum-soft">Interior</dt>
                        <dd>
                          <Ph>{`sf_${n}bed`}</Ph>
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-3">
                        <dt className="text-plum-soft">From</dt>
                        <dd>
                          <Ph>{`price_${n}bed`}</Ph>
                        </dd>
                      </div>
                    </dl>
                    <a href={listed ? `/availability?beds=${n}` : "#book"} className="link-u label mt-8 self-start text-plum">
                      {listed ? "See availability" : "Register interest"} <span className="arrow" aria-hidden>→</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* ── How it works ───────────────────────────────────────────────── */}
        <section aria-labelledby="how-title" className={`${WRAP} py-24 lg:py-36`}>
          <Heading id="how-title" eyebrow="How it works">
            From first look to handover.
          </Heading>
          <ol className="relative mt-16 grid gap-12 lg:grid-cols-4 lg:gap-10">
            <span aria-hidden className="absolute left-[11px] top-3 bottom-3 w-px bg-plum/15 lg:left-0 lg:right-0 lg:top-[11px] lg:bottom-auto lg:h-px lg:w-auto" />
            {STEPS.map((s, i) => (
              <li key={s.title} data-inview style={{ ["--d" as string]: `${i * 90}ms` }} className="relative pl-12 lg:pl-0 lg:pt-14">
                <span aria-hidden className="absolute left-0 top-0 flex h-6 w-6 items-center justify-center rounded-full border border-plum/30 bg-[#e6d6de] text-[11px] text-plum">
                  {i + 1}
                </span>
                <h3 className="font-display text-[30px] font-light leading-none">{s.title}</h3>
                <p className="mt-4 max-w-xs text-[15px] leading-relaxed text-plum-soft">{s.body}</p>
              </li>
            ))}
          </ol>
          <div data-inview className="mt-16">
            <a href="#book" className="btn-primary">
              Book a private viewing <span className="arrow" aria-hidden>→</span>
            </a>
          </div>
        </section>

        {/* ── Objections ─────────────────────────────────────────────────── */}
        <section aria-labelledby="obj-title" className="on-ink bg-ink py-24 text-bone lg:py-36">
          <div className={`${WRAP} grid gap-14 lg:grid-cols-[0.9fr_1.1fr] lg:gap-24`}>
            <div>
              <Heading id="obj-title" eyebrow="Buying before it’s built" invert>
                The questions every off-plan buyer should ask.
              </Heading>
              <p data-inview className="mt-8 max-w-md text-[16px] leading-relaxed text-bone/70">
                Buying a home that doesn&rsquo;t exist yet takes trust. Here is what protects you.
              </p>
            </div>
            <dl className="flex flex-col">
              {OBJECTIONS.map((o, i) => (
                <div key={o.q} data-inview style={{ ["--d" as string]: `${i * 70}ms` }} className="grid gap-3 border-t border-bone/12 py-8 last:border-b sm:grid-cols-[1fr_1.1fr] sm:gap-10">
                  <dt className="font-display text-[26px] font-light leading-tight">{o.q}</dt>
                  <dd className="text-[15px] leading-relaxed text-bone/75">{o.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ── Location & sales gallery ───────────────────────────────────── */}
        <section id="location" aria-labelledby="loc-title" className={`${WRAP} scroll-mt-6 py-24 lg:py-36`}>
          <div className="grid gap-14 lg:grid-cols-2 lg:gap-24">
            <div>
              <Heading id="loc-title" eyebrow="Location">
                <Ph>city</Ph> waterfront.
              </Heading>
              <p data-inview className="mt-8 max-w-lg text-[17px] leading-relaxed text-plum-soft">
                <Ph>location_detail</Ph>
              </p>
            </div>
            <div data-inview className="glass-chip self-start p-8 lg:p-10">
              <p className="label text-plum-soft">Private sales gallery</p>
              <dl className="mt-6 flex flex-col divide-y divide-plum/10 text-[15px]">
                {[
                  { k: "Address", v: <Ph>gallery_address</Ph> },
                  { k: "Opening hours", v: <Ph>gallery_hours</Ph> },
                  { k: "Telephone", v: <Ph>sales_phone</Ph> },
                  { k: "Email", v: <Ph>sales_email</Ph> },
                ].map((r) => (
                  <div key={r.k} className="flex flex-col gap-1 py-4 sm:flex-row sm:justify-between sm:gap-6">
                    <dt className="text-plum-soft">{r.k}</dt>
                    <dd>{r.v}</dd>
                  </div>
                ))}
              </dl>
              <a href="#book" className="btn-primary mt-8 w-full sm:w-auto">
                Book a private viewing <span className="arrow" aria-hidden>→</span>
              </a>
            </div>
          </div>
        </section>

        {/* ── FAQ ────────────────────────────────────────────────────────── */}
        <section id="faq" aria-labelledby="faq-title" className="scroll-mt-6 bg-paper/60 py-24 lg:py-36">
          <div className={`${WRAP} grid gap-14 lg:grid-cols-[0.9fr_1.1fr] lg:gap-24`}>
            <div className="lg:sticky lg:top-12 lg:self-start">
              <Heading id="faq-title" eyebrow="FAQ">
                Questions, answered.
              </Heading>
              <p data-inview className="mt-8 max-w-sm text-[15px] leading-relaxed text-plum-soft">
                Something else? Ask at your appointment, or write to <Ph>sales_email</Ph>.
              </p>
            </div>
            <div className="faq border-t border-plum/15">
              {FAQ.map((f, i) => (
                <details key={f.q} className="border-b border-plum/15" open={i === 0}>
                  <summary className="flex min-h-[4.5rem] items-center justify-between gap-6 py-5">
                    <span className="faq-q font-display text-[23px] font-light leading-snug sm:text-[26px]">{f.q}</span>
                    <span aria-hidden className="faq-icon relative h-4 w-4 shrink-0">
                      <span className="absolute left-0 top-1/2 h-px w-4 bg-plum" />
                      <span className="absolute left-1/2 top-0 h-4 w-px bg-plum" />
                    </span>
                  </summary>
                  <div className="faq-body max-w-xl pb-7 text-[15px] leading-relaxed text-plum-soft">{f.a}</div>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ── Booking: the final CTA, same promise and button as the hero ── */}
        <section id="book" aria-labelledby="book-title" className="on-ink scroll-mt-0 bg-ink py-24 text-bone lg:py-32">
          <div className={`${WRAP} grid gap-14 lg:grid-cols-[0.85fr_1.15fr] lg:gap-20`}>
            <div className="lg:pt-6">
              <p className="label flex items-center gap-4 text-mist">
                <span aria-hidden className="h-px w-10 bg-brass" />
                Private appointment
              </p>
              <h2 id="book-title" className="mt-6 font-display text-[clamp(2.75rem,6vw,5.25rem)] font-light leading-[0.98]">
                Thirty-two floors above the <em className="italic">water.</em> See them first.
              </h2>
              <p className="mt-8 max-w-md text-[16px] leading-relaxed text-bone/70">
                Book a private appointment at the sales gallery in <Ph>city</Ph>. Your adviser walks you through the residences that fit your brief — floor, view, layout and terms.
              </p>
              <ul className="mt-10 flex flex-col gap-3 text-[14px] text-bone/70">
                {["Private, one-to-one", "Plans and pricing for your shortlist", "No obligation"].map((t) => (
                  <li key={t} className="flex items-center gap-3">
                    <span aria-hidden className="h-px w-5 bg-brass" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="on-paper bg-paper p-6 text-plum shadow-[0_40px_90px_-30px_rgba(0,0,0,0.6)] sm:p-10 lg:p-12">
              <BookingForm />
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
      <InView />
    </div>
  );
}
