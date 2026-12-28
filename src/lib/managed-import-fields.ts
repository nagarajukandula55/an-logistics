export const managedImportFields = {
  bookings: ["awb", "location_code", "delivery_location_code", "recipient_name", "booking_date", "box_count", "boxes_json", "weight_kg", "length_cm", "breadth_cm", "height_cm", "reference"],
  tracking: ["awb", "status", "event_at", "note"],
} as const;
