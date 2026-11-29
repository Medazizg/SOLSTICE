import { MobileMenu } from "./MobileMenu";
import { SITE_LINKS } from "./links";

/** Header for the flat pages. `cta` = show the booking button (off on the booking result pages). */
export function SiteHeader({ cta = true }: { cta?: boolean }) {
  return (
    <header className="relative z-30 mx-auto flex max-w-[88rem] items-center justify-between gap-6 px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4 sm:px-8 lg:px-14 lg:pt-8">
      <a href="/residences" className="group flex flex-col gap-1" aria-label="Solstice Residences — home">
        <span className="font-display text-[22px] font-light leading-none tracking-[0.3em] text-plum transition-opacity duration-500 ease-lux group-hover:opacity-70">
          SOLSTICE
        </span>
        <span className="label text-[9px] text-plum-soft">Residences</span>
      </a>

      <nav aria-label="Main" className="hidden items-center gap-9 lg:flex">
        {SITE_LINKS.map((l) => (
          <a key={l.href} href={l.href} className="link-u label text-plum">
            {l.label}
          </a>
        ))}
      </nav>

      <div className="flex items-center gap-2 sm:gap-4">
        {cta && (
          <a href="/residences#book" className="btn-primary hidden !min-h-11 !px-5 sm:inline-flex">
            Book a viewing
          </a>
        )}
        <MobileMenu />
      </div>
    </header>
  );
}
