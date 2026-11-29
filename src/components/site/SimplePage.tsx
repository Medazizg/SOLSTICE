import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

/** Shell for the short flat pages: booking results, legal, 404. */
export function SimplePage({ eyebrow, title, children, cta = true }: { eyebrow: string; title: React.ReactNode; children: React.ReactNode; cta?: boolean }) {
  return (
    <div className="site flex flex-col">
      <a href="#main" className="label sr-only z-50 bg-plum px-5 py-3 text-paper focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to content
      </a>
      <SiteHeader cta={cta} />
      <main id="main" className="mx-auto w-full max-w-[88rem] flex-1 px-4 pb-28 pt-16 sm:px-8 lg:px-14 lg:pt-24">
        <p className="label flex items-center gap-4 text-plum-soft">
          <span aria-hidden className="h-px w-10 bg-brass" />
          {eyebrow}
        </p>
        <h1 className="mt-7 max-w-4xl font-display text-[clamp(3rem,7vw,6rem)] font-light leading-[0.98] tracking-[-0.015em]">{title}</h1>
        <div className="mt-10 max-w-2xl text-[17px] leading-relaxed text-plum-soft">{children}</div>
      </main>
      <SiteFooter />
    </div>
  );
}
