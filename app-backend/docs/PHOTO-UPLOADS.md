# Photo preparation

Photo pickers share `app-ui/src/app/services/photo-preparation.ts` across messages, support, profiles, property/room photos, permits/identity documents, payment receipts, and maintenance requests. Generic multipart image uploads use the same preparation function.

Users can select JPG, PNG, or WebP originals up to 100 MB, including files above the former 50 MB source cap. Photos above 1 MB are checked for a readable header and no more than 40 megapixels before decoding. The browser resizes them to fit within 2000 × 2000 pixels and encodes WebP (or a supported browser fallback) before uploading. It retries with lower quality and dimensions if necessary. Failure leaves a visible error instead of sending an oversized payload. Originals above 100 MB are rejected before decoding, without clearing existing attachments. Compact photos retain their original bytes and are still validated and normalized by the server.

Only one large photo is processed at a time across pickers, avoiding concurrent large bitmap allocations. Blob URLs and canvas memory are released after processing or failure. Existing busy states and form/conversation versions prevent submitting incomplete preparations or attaching late results to a different record.

Server limits stay enforced: 10 MB per message/support photo, 5 MB for normal image/receipt/document uploads, and 2 MB per maintenance photo. Existing photo-count limits, authentication, file validation, decoded pixel limits, and JSON body limits remain in force. The browser sends prepared images within each destination's cap; direct API calls cannot bypass those limits.

Video upload validation is independent and unchanged: one MP4/WebM video per message, at most 20 MB and 30 seconds, checked on the client and server. No database migration or backend configuration change is required.
