async function pagedQuery(db, sql, values, query) {
  if (query.page === undefined) return (await db.query(sql, values)).rows;
  const page = Number(query.page),
    pageSize = Number(query.pageSize || 25);
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  )
    throw Object.assign(new Error('Choose a valid page and page size (1–100).'), { status: 400 });
  const n = values.length;
  const result = await db.query(
    `WITH records AS (${sql}) SELECT
    (SELECT COALESCE(jsonb_agg(to_jsonb(page_record)),'[]'::jsonb) FROM (SELECT * FROM records LIMIT $${n + 1} OFFSET $${n + 2}) page_record) AS records,
    (SELECT count(*)::integer FROM records) AS total`,
    [...values, pageSize, (page - 1) * pageSize],
  );
  return { ...result.rows[0], page, pageSize };
}
module.exports = { pagedQuery };
