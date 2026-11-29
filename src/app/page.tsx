import { Experience } from "@/components/Experience";

export default function Page() {
  return (
    <>
      {/* First focusable element: keyboard / screen-reader users can bypass the 3D canvas. */}
      <a
        href="/availability"
        className="label sr-only z-[100] border border-brass bg-ink px-5 py-3 text-brass focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to the accessible availability list
      </a>
      <noscript>
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-ink px-6 text-center">
          <p className="font-display text-4xl font-light text-bone">Solstice Residences</p>
          <p className="max-w-md text-[15px] font-light text-bone/70">
            The 3D experience needs JavaScript. Every residence, with prices and availability, is on the list view.
          </p>
          <a href="/availability" className="label border border-brass/60 px-5 py-3 text-brass">
            View availability
          </a>
        </div>
      </noscript>
      <Experience />
    </>
  );
}
