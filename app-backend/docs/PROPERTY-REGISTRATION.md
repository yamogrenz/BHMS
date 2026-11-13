# Property registration

Owners add a property in two steps:

1. **Property details and listing photos:** name, business email and mobile number, street address, Kalibo barangay, property rules, and photos of the building, entrance or shared areas. Municipality and province remain Kalibo and Aklan. Recommend 3–5 listing photos; at least one is required to continue and submit. The first photo is the cover; owners can change it before submitting or in Edit property. Room photos remain separate in Add Room.
2. **Mayor's Permit:** at least one clear photo, date issued, expiry date, permit number, plate number, permit year, and classification as printed on the document.

Back preserves both steps and selected photos. Each section accepts up to five JPG, PNG or WebP images, up to 5 MB each. Photos can be enlarged or removed before submission.

**Save draft** stores incomplete details and selected photos privately for the signed-in owner. Photos are optional in a draft. Opening Add property restores the saved draft, which can also be discarded. Closing the form discards unsaved changes but keeps an explicitly saved draft. Only the final submission creates a property, with pending status for administrator review, and removes the saved draft.

Permit details and photos are available to the property owner and administrators, and are excluded from public listings. Property cards and public listings use only listing photos, never permit images. Existing properties without listing photos show a placeholder until their owner adds photos; their approval status is unchanged.

The API accepts listing photos in `propertyImages`, permit photos in `permitImages`, and six fields inside `permitDetails` (`issuedDate`, `expiryDate`, `permitNumber`, `plateNumber`, `permitYear`, `classification`). It validates dates, field lengths, image contents and the year before saving. Property and photo metadata are saved in one transaction. Public responses expose `property_images` only. Private drafts use the owner-scoped `/api/boarding-houses/draft` GET, PUT and DELETE endpoints.

Apply dated database migrations with `npm run db:migrate` when deploying, including `20261108-property-mayors-permit.sql` and `20261108-z-property-listing-photos.sql`. The latter separates legacy permit metadata and adds private property drafts. Restart the backend after updating the route code.

Validation:

```powershell
node --test tests/unit/mayors-permit.test.js
node --test tests/unit/property-photos.test.js
node --test tests/integration/property-permit.integration.test.js
node tests/browser/property-create.cjs
```

The browser check uses the built frontend and an isolated mock API; it does not submit real properties or documents.
