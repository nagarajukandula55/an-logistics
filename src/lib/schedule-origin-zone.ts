export function scheduleOriginZone(matrixType: string, name: string, sourceSheet?: string | null): string {
  if (matrixType === "CPDP_ECOM") return "E-commerce schedule (origin to confirm)";
  if (matrixType === "DOMESTIC_TS_BASE") return "Branch schedule (origin to confirm)";
  if (sourceSheet?.startsWith("EP ")) return "EP reverse schedule (origin to confirm)";
  if (sourceSheet?.startsWith("BP & BS")) return "BP & BS reverse schedule (origin to confirm)";
  const match = name.match(/\b(South Zone|West Zone|East Zone|North Zone|Srinagar|Guwahati|Bobbili|East Zone|Jammu|Special Zone)\b/i);
  return match?.[1] || "Other source zone (confirm origin)";
}
