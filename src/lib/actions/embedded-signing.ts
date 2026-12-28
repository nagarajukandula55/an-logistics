"use server";
import { revalidatePath } from "next/cache";
import { authorizedEmbeddedAgreement, getManagedSigningUrl } from "@/lib/managed-embedded-signing";
import { completeManagedAgreement } from "@/lib/managed-agreements";

export async function openEmbeddedSigning(id: string): Promise<{ url?: string; error?: string }> {
  try { return { url: await getManagedSigningUrl(id) }; }
  catch { return { error: "Signing could not be opened. Check your login or contact operations." }; }
}

export async function refreshEmbeddedSigning(id: string): Promise<{ error?: string }> {
  try {
    const agreement = await authorizedEmbeddedAgreement(id);
    if (agreement.status !== "SIGNED") await completeManagedAgreement(agreement.id);
    revalidatePath("/portal/managed");
    revalidatePath("/client-operations");
    return {};
  } catch { return { error: "Signing is not yet complete or the signed PDF is not available. Try again shortly." }; }
}
