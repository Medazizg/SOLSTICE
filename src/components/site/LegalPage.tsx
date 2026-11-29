import { Ph } from "./Ph";
import { SimplePage } from "./SimplePage";

/**
 * Legal page skeleton. The text is NOT legal advice and is deliberately left as placeholders:
 * each section's body must come from the developer's counsel before launch.
 */
export function LegalPage({ title, sections }: { title: string; sections: { heading: string; token: string }[] }) {
  return (
    <SimplePage eyebrow="Legal" title={title}>
      <p className="border-l-2 border-brass bg-paper/60 px-5 py-4 text-[14px]">
        Draft structure. The text of each section is to be supplied by <Ph>developer_legal_entity</Ph>&rsquo;s legal counsel. Last updated <Ph>legal_updated_date</Ph>.
      </p>
      <div className="mt-12 flex flex-col gap-10">
        {sections.map((s, i) => (
          <section key={s.heading} aria-labelledby={`s-${i}`}>
            <h2 id={`s-${i}`} className="font-display text-[28px] font-light text-plum">
              {i + 1}. {s.heading}
            </h2>
            <p className="mt-3">
              <Ph>{s.token}</Ph>
            </p>
          </section>
        ))}
      </div>
    </SimplePage>
  );
}
