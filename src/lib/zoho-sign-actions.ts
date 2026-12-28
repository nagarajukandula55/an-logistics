export type ZohoSigner = { recipient_name: string; recipient_email: string; action_type: string; signing_order: number; verify_recipient: boolean; verification_type: string; is_embedded?: boolean };

export function zohoSigners(client: { name: string; email: string }, counter?: { name: string; email: string } | null, embeddedClient = false): ZohoSigner[] {
  return [client, ...(counter ? [counter] : [])].map((person, index) => ({
    recipient_name: person.name, recipient_email: person.email, action_type: "SIGN", signing_order: index, verify_recipient: true, verification_type: "EMAIL", ...(index === 0 && embeddedClient ? { is_embedded: true } : {}),
  }));
}

// Zoho assigns action IDs when the document is created. Preserve those IDs and
// any fields returned by Zoho when submitting or resuming an existing draft.
export function zohoSubmissionActions(actions: unknown, expected: ZohoSigner[]) {
  if (!Array.isArray(actions) || actions.length !== expected.length) throw new Error("Check the recipients in the Zoho draft before sending.");
  return expected.map(signer => {
    const action = actions.find(a => typeof a?.recipient_email === "string" && a.recipient_email.toLowerCase() === signer.recipient_email.toLowerCase());
    if (!action?.action_id || action.action_type !== "SIGN") throw new Error("Check the signatories in the Zoho draft before sending.");
    if (signer.is_embedded && action.is_embedded !== true) throw new Error("Check embedded signing is enabled for the client in the Zoho draft.");
    const hasSignature = (value: unknown): boolean => {
      if (Array.isArray(value)) return value.some(hasSignature);
      if (!value || typeof value !== "object") return false;
      const field = value as Record<string, unknown>;
      if (String(field.field_type_name || field.field_category || "").toLowerCase() === "signature") return true;
      if (Array.isArray(field.signature_fields) && field.signature_fields.length) return true;
      return false;
    };
    if (!hasSignature(action.fields) && !hasSignature(action)) throw new Error("A signature field is missing. Open the draft in Zoho, place a signature field for each signer, save it, then resume.");
    return { ...signer, action_id: String(action.action_id), ...(action.fields ? { fields: action.fields } : {}) };
  });
}
