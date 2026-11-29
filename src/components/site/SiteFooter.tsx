import { Ph } from "./Ph";
import { LEGAL_LINKS, SITE_LINKS } from "./links";

export function SiteFooter() {
  return (
    <footer className="on-ink bg-ink text-bone">
      <div className="mx-auto grid max-w-[88rem] gap-12 px-4 py-16 sm:px-8 lg:grid-cols-[1.2fr_1fr_1fr] lg:px-14 lg:py-20">
        <div>
          <p className="font-display text-[26px] font-light leading-none tracking-[0.3em]">SOLSTICE</p>
          <p className="label mt-2 text-[9px] text-mist">Residences</p>
          <p className="mt-8 max-w-sm text-[14px] leading-relaxed text-bone/70">
            Sales gallery: <Ph>gallery_address</Ph>
            <br />
            Open <Ph>gallery_hours</Ph>
          </p>
        </div>
        <nav aria-label="Footer">
          <p className="label text-mist">Explore</p>
          <ul className="mt-5 flex flex-col gap-3">
            {SITE_LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href} className="link-u text-[15px] text-bone/85">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Legal">
          <p className="label text-mist">Legal</p>
          <ul className="mt-5 flex flex-col gap-3">
            {LEGAL_LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href} className="link-u text-[15px] text-bone/85">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="border-t border-bone/10">
        <div className="mx-auto flex max-w-[88rem] flex-col gap-4 px-4 py-8 text-[12px] leading-relaxed text-bone/55 sm:px-8 lg:flex-row lg:justify-between lg:px-14">
          <p>
            © <Ph>year</Ph> <Ph>developer_legal_entity</Ph>. All rights reserved.
          </p>
          <p className="max-w-2xl lg:text-right">
            Images are artist&rsquo;s impressions. Layouts, sizes, prices and dates are indicative and may change. <Ph>offplan_disclaimer</Ph>
          </p>
        </div>
      </div>
    </footer>
  );
}
