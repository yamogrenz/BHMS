Message attachments
===================

Chat, Message owner/tenant popups and KALIrent Support accept up to three JPG,
PNG or WebP photos of 10 MiB each. The server decodes, limits image dimensions,
removes metadata and normalizes them to WebP. Other photo upload workflows keep
their existing limits.

Each message can also attach one MP4 (H.264) or WebM video, at most 30 seconds
and 20 MiB. The client uploads the file separately as multipart data, displays
real upload progress, and waits for server verification before enabling Send.
The server checks byte limits, container signatures, streams, codecs, dimensions
and duration with ffprobe. Browser playback is loaded on demand with an
authenticated request; access tokens never appear in media URLs.

Deployment
----------

* Install FFmpeg (including ffprobe) on the API host. Put ffprobe on PATH or set
  FFPROBE_PATH to its executable. The API fails closed if the validator is missing.
* Run `node scripts/database/migrate-message-videos.js` (or the normal dated
  migration runner). The migration preserves all existing messages.
* Restart the API after deploying. Persist and back up `uploads/`, including
  `uploads/private-message-videos/`. Do not expose that folder through static
  file hosting: videos must be served by `/api/message-media/:id`.
* Schedule `node scripts/jobs/cleanup-message-videos.js` daily to remove expired
  pending uploads and files orphaned by account deletion or interrupted uploads.
* Keep a reverse proxy request limit of at least 42 MiB for three 10 MiB photos
  encoded in JSON. The included nginx template already uses 42m.
* Permit `media-src 'self' blob:` in the frontend CSP. The source and nginx
  example include it. No public media bucket is needed for local deployment.

Uploads are owned by the uploading account and scoped to chat or Support.
An upload is consumed once inside the message transaction; idempotent retries
must reference the same video. Unsent uploads expire after 24 hours and are
cleaned up during new uploads. Removing an unsent attachment deletes its file.
Private admin support notes are unavailable to requesters. Deleting a chat
continues to hide that user's earlier videos, preserving the existing inbox policy.
