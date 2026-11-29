import type { UnitStatus } from "@/data/units";

const COLOR: Record<UnitStatus, string> = {
  available: "bg-available",
  reserved: "bg-reserved",
  sold: "bg-sold",
};

export function statusLabel(s: UnitStatus): string {
  return s === "available" ? "Available" : s === "reserved" ? "Reserved" : "Sold";
}

export function StatusDot({ status }: { status: UnitStatus }) {
  return <span className={`inline-block h-1.5 w-1.5 rounded-full ${COLOR[status]}`} />;
}
