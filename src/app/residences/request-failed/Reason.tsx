"use client";

/**
 * The failure reason comes from `?reason=` (set by the appointment handler's redirect). Read in
 * the browser, so the page is identical on the static export and on Node; before hydration (or
 * without JavaScript) the generic message shows.
 */
import { useEffect, useState } from "react";

const COPY: Record<string, string> = {
  invalid: "Some details were missing or incomplete, so your request wasn’t sent.",
  not_configured: "Online booking isn’t connected yet, so your request wasn’t sent.",
  rate_limited: "We received too many requests from this connection, so your request wasn’t sent. Please wait a few minutes.",
  upstream: "Something went wrong on our side, so your request wasn’t sent.",
  bad_request: "Your request couldn’t be read, so it wasn’t sent.",
};

export function Reason() {
  const [reason, setReason] = useState("");
  useEffect(() => setReason(new URLSearchParams(window.location.search).get("reason") ?? ""), []);
  return <p>{COPY[reason] ?? COPY.upstream}</p>;
}
