"use client";

/**
 * Private sales-gallery appointment form.
 *
 * Works without JavaScript: a plain POST to /api/appointment with native `required` checks; the
 * handler answers with a redirect to /residences/requested or /residences/request-failed. The
 * same path is served by the Next route on Node and by the Pages Function on Cloudflare.
 * With JavaScript: shared validation (lib/booking) with inline errors and an error summary,
 * a loading state, then an in-place success panel or a specific, retryable error.
 *
 * States: empty (helper copy) · invalid (per field + summary) · submitting · success · error
 * (not connected · network · server).
 */
import { useEffect, useRef, useState } from "react";
import {
  BEDROOM_CHOICES,
  type BookingErrors,
  type BookingField,
  FIELD_ORDER,
  PURPOSE_CHOICES,
  RESIDENCE_CHOICES,
  TIME_CHOICES,
  isoDay,
  validateBooking,
} from "@/lib/booking";

type Status = "idle" | "submitting" | "success" | "error";
type ErrorKind = "not_configured" | "rate_limited" | "network" | "server";

const FIELD_LABEL: Record<BookingField, string> = {
  name: "Full name",
  email: "Email",
  phone: "Phone",
  country: "Country of residence",
  bedrooms: "Bedrooms",
  purpose: "Buying",
  residence: "Residence",
  date: "Preferred date",
  time: "Preferred time",
  message: "Anything we should prepare?",
  consent: "Privacy consent",
};

/** Local calendar day (the date input works in local time). */
const localToday = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return isoDay(d);
};

export function BookingForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLHeadingElement>(null);
  const [enhanced, setEnhanced] = useState(false);
  const [minDate, setMinDate] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<Status>("idle");
  const [errorKind, setErrorKind] = useState<ErrorKind>("server");
  const [errors, setErrors] = useState<BookingErrors>({});
  const [showSummary, setShowSummary] = useState(false);
  const [sentTo, setSentTo] = useState({ name: "", email: "" });
  const [residence, setResidence] = useState("");

  useEffect(() => {
    setEnhanced(true);
    setMinDate(localToday());
    // /residences?residence=unit_L19_A#book (from availability or the 3D panel) preselects it.
    const fromUrl = new URLSearchParams(window.location.search).get("residence");
    if (fromUrl && RESIDENCE_CHOICES.some((c) => c.value === fromUrl)) setResidence(fromUrl);
  }, []);
  useEffect(() => {
    if (status === "success") successRef.current?.focus();
  }, [status]);

  const read = () => Object.fromEntries(new FormData(formRef.current ?? undefined).entries());

  /** Re-check a field once it has been reported, so its error clears as soon as it's fixed. */
  const recheck = (field: BookingField) => {
    if (!errors[field]) return;
    const r = validateBooking(read(), localToday());
    setErrors((prev) => {
      const next = { ...prev };
      if (r.ok || !r.errors[field]) delete next[field];
      else next[field] = r.errors[field];
      return next;
    });
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status === "submitting") return;
    const raw = read();
    const r = validateBooking(raw, localToday());
    if (!r.ok) {
      setErrors(r.errors);
      setShowSummary(true);
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    setErrors({});
    setShowSummary(false);
    setStatus("submitting");
    try {
      const res = await fetch("/api/appointment", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...r.data, company: raw.company ?? "" }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; errors?: BookingErrors };
      if (res.ok && body.ok) {
        setSentTo({ name: r.data.name.split(/\s+/)[0] ?? "", email: r.data.email });
        setStatus("success");
        return;
      }
      if (res.status === 422 && body.errors) {
        setErrors(body.errors);
        setShowSummary(true);
        setStatus("idle");
        requestAnimationFrame(() => summaryRef.current?.focus());
        return;
      }
      setErrorKind(body.error === "not_configured" ? "not_configured" : body.error === "rate_limited" ? "rate_limited" : "server");
      setStatus("error");
    } catch {
      setErrorKind("network");
      setStatus("error");
    }
  };

  if (status === "success") {
    return (
      <div role="status" className="flex min-h-[28rem] flex-col justify-center">
        <p className="label text-plum-soft">Request received</p>
        <h3 ref={successRef} tabIndex={-1} className="mt-4 font-display text-[40px] font-light leading-[1.05] outline-none">
          Thank you{sentTo.name ? `, ${sentTo.name}` : ""}.
        </h3>
        <p className="mt-5 max-w-md text-[16px] leading-relaxed text-plum-soft">
          We&rsquo;ll contact you at <span className="text-plum">{sentTo.email}</span> to confirm the time of your private appointment.
        </p>
        <div className="mt-10 flex flex-wrap items-center gap-6">
          <a href="/" className="btn-ghost text-plum">
            Explore in 3D <span className="arrow" aria-hidden>→</span>
          </a>
          <a href="/availability" className="link-u label text-plum">
            View availability
          </a>
        </div>
      </div>
    );
  }

  const errorIds = (f: BookingField) => (errors[f] ? `${f}-error` : undefined);
  const describedBy = (f: BookingField, hint?: string) => [hint, errorIds(f)].filter(Boolean).join(" ") || undefined;
  const busy = status === "submitting";
  const reported = FIELD_ORDER.filter((f) => errors[f]);

  return (
    <form ref={formRef} action="/api/appointment" method="post" noValidate={enhanced} onSubmit={submit} aria-describedby="form-intro" className="flex flex-col gap-8">
      <p id="form-intro" className="text-[14px] leading-relaxed text-plum-soft">
        Fields marked <span aria-hidden>*</span>
        <span className="sr-only">with an asterisk</span> are required. It takes about a minute.
      </p>

      {showSummary && reported.length > 0 && (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="border-l-2 border-alert bg-alert/[0.06] px-5 py-4 outline-none">
          <p className="text-[15px] font-normal text-alert">
            {reported.length === 1 ? "One detail needs attention:" : `${reported.length} details need attention:`}
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {reported.map((f) => (
              <li key={f}>
                <a href={`#f-${f}`} className="text-[14px] text-alert underline underline-offset-4">
                  {FIELD_LABEL[f]}: {errors[f]}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Honeypot: hidden from people and assistive tech; bots fill it. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Company <input type="text" name="company" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div className="grid gap-8 sm:grid-cols-2">
        <Text id="name" label="Full name" required autoComplete="name" error={errors.name} onBlur={() => recheck("name")} />
        <Text id="email" label="Email" type="email" required autoComplete="email" inputMode="email" error={errors.email} onBlur={() => recheck("email")} />
        <Text
          id="phone"
          label="Phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          placeholder="+00 000 000 000"
          hint="With country code. Optional."
          error={errors.phone}
          onBlur={() => recheck("phone")}
        />
        <Text id="country" label="Country of residence" autoComplete="country-name" hint="Optional." error={errors.country} />
      </div>

      <Choices name="bedrooms" legend="Bedrooms" choices={BEDROOM_CHOICES} error={errors.bedrooms} />
      <Choices name="purpose" legend="Buying" choices={PURPOSE_CHOICES} error={errors.purpose} />

      <div className="flex flex-col gap-1">
        <label htmlFor="f-residence" className="label text-plum-soft">
          Residence <span className="normal-case tracking-normal">(optional)</span>
        </label>
        <select
          id="f-residence"
          name="residence"
          value={residence}
          onChange={(e) => {
            setResidence(e.target.value);
            recheck("residence");
          }}
          aria-invalid={errors.residence ? true : undefined}
          aria-describedby={describedBy("residence")}
          className="field-input"
        >
          <option value="">No specific residence</option>
          {RESIDENCE_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <FieldError id="residence" error={errors.residence} />
      </div>

      <div className="grid gap-8 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="f-date" className="label text-plum-soft">
            Preferred date <span aria-hidden>*</span>
          </label>
          <input
            id="f-date"
            name="date"
            type="date"
            required
            min={minDate}
            aria-invalid={errors.date ? true : undefined}
            aria-describedby={describedBy("date")}
            onChange={() => recheck("date")}
            className="field-input"
          />
          <FieldError id="date" error={errors.date} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="f-time" className="label text-plum-soft">
            Preferred time
          </label>
          <select id="f-time" name="time" defaultValue="" aria-describedby={describedBy("time")} className="field-input">
            <option value="">No preference</option>
            {TIME_CHOICES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <FieldError id="time" error={errors.time} />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="f-message" className="label text-plum-soft">
          Anything we should prepare?
        </label>
        <textarea id="f-message" name="message" rows={3} maxLength={2000} placeholder="Floors, views or residences you'd like to see" className="field-input" />
      </div>

      <div className="flex flex-col gap-1">
        <label className="flex cursor-pointer items-start gap-3 text-[14px] leading-relaxed text-plum-soft">
          <input
            id="f-consent"
            name="consent"
            type="checkbox"
            required
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={describedBy("consent")}
            onChange={() => recheck("consent")}
            className="mt-1 h-4 w-4 shrink-0 accent-[#3A2F38]"
          />
          <span>
            I agree that my details are used to arrange this appointment, as described in the{" "}
            <a href="/privacy" className="text-plum underline underline-offset-4">
              privacy policy
            </a>
            . <span aria-hidden>*</span>
          </span>
        </label>
        <FieldError id="consent" error={errors.consent} />
      </div>

      {status === "error" && (
        <div role="alert" className="border-l-2 border-alert bg-alert/[0.06] px-5 py-4 text-[14px] leading-relaxed text-alert">
          {errorKind === "not_configured" ? (
            <>
              <p className="font-normal">Online booking isn&rsquo;t connected yet.</p>
              <p className="mt-1">Your details weren&rsquo;t sent. Please contact the sales gallery directly: {"{{sales_phone}}"} · {"{{sales_email}}"}.</p>
            </>
          ) : errorKind === "rate_limited" ? (
            <>
              <p className="font-normal">Too many requests from this connection.</p>
              <p className="mt-1">Please wait a few minutes and try again, or contact the sales gallery: {"{{sales_phone}}"} · {"{{sales_email}}"}.</p>
            </>
          ) : errorKind === "network" ? (
            <>
              <p className="font-normal">We couldn&rsquo;t reach our server.</p>
              <p className="mt-1">Check your connection and try again — nothing you entered has been lost.</p>
            </>
          ) : (
            <>
              <p className="font-normal">Something went wrong on our side.</p>
              <p className="mt-1">Please try again in a moment, or contact the sales gallery: {"{{sales_phone}}"} · {"{{sales_email}}"}.</p>
            </>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-6">
        <button type="submit" className="btn-primary" aria-busy={busy} disabled={busy}>
          {busy ? (
            <>
              <span className="spinner" aria-hidden /> Sending…
            </>
          ) : (
            <>
              {status === "error" ? "Try again" : "Book a private viewing"} <span className="arrow" aria-hidden>→</span>
            </>
          )}
        </button>
        <p className="text-[13px] text-plum-soft">No obligation. We reply within <span className="ph">{"{{reply_time}}"}</span>.</p>
      </div>
      <p aria-live="polite" className="sr-only">
        {busy ? "Sending your request" : ""}
      </p>
    </form>
  );
}

function FieldError({ id, error }: { id: BookingField; error?: string }) {
  if (!error) return null;
  return (
    <p id={`${id}-error`} className="mt-1.5 text-[13px] text-alert">
      {error}
    </p>
  );
}

function Text({
  id,
  label,
  hint,
  error,
  required,
  ...rest
}: { id: BookingField; label: string; hint?: string; error?: string; required?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`f-${id}`} className="label text-plum-soft">
        {label} {required && <span aria-hidden>*</span>}
      </label>
      <input
        id={`f-${id}`}
        name={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, error ? `${id}-error` : undefined].filter(Boolean).join(" ") || undefined}
        className="field-input"
        {...rest}
      />
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-[12px] text-plum-soft">
          {hint}
        </p>
      )}
      <FieldError id={id} error={error} />
    </div>
  );
}

function Choices({ name, legend, choices, error }: { name: BookingField; legend: string; choices: readonly { value: string; label: string }[]; error?: string }) {
  return (
    <fieldset id={`f-${name}`} aria-describedby={error ? `${name}-error` : undefined} className="flex flex-col gap-3">
      <legend className="label mb-3 text-plum-soft">
        {legend} <span className="normal-case tracking-normal">(optional)</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((c) => (
          <span key={c.value} className="relative">
            <input id={`${name}-${c.value}`} type="radio" name={name} value={c.value} className="chip-input" />
            <label htmlFor={`${name}-${c.value}`} className="chip">
              {c.label}
            </label>
          </span>
        ))}
      </div>
      <FieldError id={name} error={error} />
    </fieldset>
  );
}
