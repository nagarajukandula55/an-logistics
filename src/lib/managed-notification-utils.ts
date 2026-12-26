import { createHash, randomBytes } from "node:crypto";

export function managedToken() {
  const token = randomBytes(24).toString("base64url");
  return { token, hash: hashManagedToken(token) };
}
export function hashManagedToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
export function managedPublicUrl() {
  const raw = process.env.MANAGED_PUBLIC_URL;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch { return null; }
}
