export function LocationSummary({ value, label }: { value: unknown; label: string }) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return <p className="text-sm text-ink-2">{label} location not recorded.</p>;
  const location = value as Record<string, unknown>;
  const field = (key: string) => typeof location[key] === "string" ? location[key] as string : "";
  return <div className="text-sm"><p className="font-medium">{label} · {field("code")} {field("name")}</p><p>{[field("address"), field("city"), field("pincode")].filter(Boolean).join(", ")}</p>{(field("contactName") || field("contactPhone")) && <p className="text-ink-2">{[field("contactName"), field("contactPhone")].filter(Boolean).join(" · ")}</p>}</div>;
}
