# Rent payment receipts

PayMongo checkout, merchant onboarding and provider callbacks have been removed from KALIrent.

Tenants pay the owner directly and upload a rent receipt. The owner reviews the receipt, confirms receiving the money, and marks the payment paid. Owners can also decline a receipt with a reason.

GCash receiving details remain optional. The receipt workflow also accepts bank transfer and cash receipts. No gateway account or API key is required.

See [Rent receipts and owner review](RENT-RECEIPTS.md) for the current workflow, validation and history protections. Existing payment history and old database migrations are retained.
