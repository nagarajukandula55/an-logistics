export function signingOrigin() {
  const url = new URL(process.env.NEXT_PUBLIC_APP_URL || "https://logistics.angroup.in");
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "localhost")) throw new Error("Configure the HTTPS Logistics application URL.");
  return url.origin;
}
