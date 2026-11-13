// Synthetic UUIDs for test fixtures only. Production IDs use gen_random_uuid().
const publicId = (id) => '00000000-0000-4000-8000-' + String(id).padStart(12, '0');
async function reference(client, id) {
  if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0) return String(id);
  return (
    (await client.query('SELECT public_id FROM users WHERE id=$1', [id])).rows[0]?.public_id ??
    publicId(id)
  );
}
// Existing workflow tests express fixtures by their internal ID; translate at the
// test client boundary, just as the UI uses public_id supplied by API records.
async function requestReferences(client, route, body) {
  route = await replaceAsync(
    route,
    /((?:users|application|contacts)\/)(\d+)(?=\?|$|\/)/g,
    async (_, prefix, id) => prefix + (await reference(client, id)),
  );
  if (/^\/(?:\d+)(?:\?|$)/.test(route))
    route = route.replace(
      /^\/(\d+)/,
      '/' + (await reference(client, route.slice(1).split('?')[0])),
    );
  if (route.includes('deletion-check?ids=')) {
    const [prefix, ids] = route.split('?ids=');
    route =
      prefix +
      '?ids=' +
      (
        await Promise.all(
          ids.split(',').map((id) => (/^\d+$/.test(id) ? reference(client, id) : id)),
        )
      ).join(',');
  }
  if (body) {
    body = { ...body };
    if (typeof body.contactId === 'number')
      body.contactId = await reference(client, body.contactId);
    if (Array.isArray(body.userIds))
      body.userIds = await Promise.all(
        body.userIds.map((id) => (typeof id === 'number' ? reference(client, id) : id)),
      );
    if (Array.isArray(body.owners))
      body.owners = await Promise.all(
        body.owners.map(async (owner) => ({
          ...owner,
          id: typeof owner.id === 'number' ? await reference(client, owner.id) : owner.id,
        })),
      );
  }
  return { route, body };
}
async function replaceAsync(text, pattern, fn) {
  const matches = [...text.matchAll(pattern)];
  for (const match of matches.reverse())
    text =
      text.slice(0, match.index) + (await fn(...match)) + text.slice(match.index + match[0].length);
  return text;
}
module.exports = { publicId, reference, requestReferences };
