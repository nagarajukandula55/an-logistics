// GST state codes. Review against the GST portal when codes change.
// https://tutorial.gst.gov.in/downloads/news/approved_monthly_gst_data_for_publishing_sep_2025.pdf
export const GST_STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka",
  "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory",
};
export function validGstState(code: string) { return Object.hasOwn(GST_STATES, code); }
export function invoiceLocalDate(date: Date) { return new Date(date.getTime() + 330 * 60000).toISOString().slice(0, 10); }
export function invoiceFinancialYear(date: Date) {
  const local = new Date(date.getTime() + 330 * 60000);
  const year = local.getUTCFullYear() - (local.getUTCMonth() < 3 ? 1 : 0);
  return `${String(year).slice(-2)}-${String(year + 1).slice(-2)}`;
}
export function managedInvoiceNumber(fy: string, serial: number) {
  if (!/^\d{2}-\d{2}$/.test(fy) || !Number.isInteger(serial) || serial < 1 || serial > 999999) throw new Error("Invoice sequence exhausted or invalid.");
  return `LG/${fy}/${String(serial).padStart(6, "0")}`;
}
