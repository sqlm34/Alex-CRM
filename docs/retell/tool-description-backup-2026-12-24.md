# checkAvailability description (Retell draft V66), Dec 24, 2026
Old (V65): Get available arrival windows for an exact date in Indianapolis time. This does not reserve or confirm an appointment.
New (V66 draft): Get available arrival windows for an exact date in Indianapolis time. This does not reserve or confirm an appointment. Call it only after checkServiceArea returned covered:true in this call; never before the caller gave a covered ZIP.
Endpoint, timeout (15 s), retries (1) and fields unchanged. CRM code unchanged.
