# Profile photos

After a tenant or owner registers, the next step offers **Choose photo**, **Save photo & continue**, and **Skip for now**. Saving or skipping returns to sign in. Owner approval remains required. Tenants who create their account from a lease invitation receive the same optional step before opening their linked leases.

Existing tenants, owners and administrators can open the top-right account menu and choose **Upload profile photo** (or **Change profile photo**) beside **Sign out**. The editor previews the chosen image and allows removing the selection before saving. Successful uploads update the avatar/session immediately and show a dismissible notice for 10 seconds.

Record identities also show the public profile photo beside the person's name: bookings, visits, leases, payment records, maintenance requests, admin user/owner records and messaging. Missing or failed photos show initials. Click a photo to view it larger; Escape or the viewer's close button returns focus to that avatar and preserves the record or conversation underneath. Related record identities refresh through the dashboard's existing live-update checks when profile photos change.

Uploads accept JPG, PNG and WebP up to 5 MB. The backend decodes and normalizes images to WebP, assigns a random filename, and updates `users.profile_image` and `images` together. Replacing a photo removes the account's previous profile-image records/files after commit. Failed database writes remove the new file. The current profile URL is included in login and `/api/auth/me` responses.

No database migration is required: this uses the existing profile-image column and image storage. Restart the API after updating the code.

Authenticated uploads use `POST /api/images` with `imageType=profile`. Immediately after registration, `POST /api/auth/registration-photo` accepts the `X-Profile-Setup-Token` returned by signup. This grant lasts 15 minutes, is limited to the newly registered account's profile photo, and uses a separate signing key derived from the server secret. It cannot authorize dashboard APIs or bypass owner approval. Skipping leaves the account fully registered; a photo can be added after signing in.
