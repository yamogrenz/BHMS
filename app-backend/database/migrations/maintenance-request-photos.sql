-- Private attachments are returned only through the authorized request-details API.
CREATE TABLE IF NOT EXISTS maintenance_request_photos (
  request_id BIGINT NOT NULL REFERENCES maintenance_requests(id) ON DELETE RESTRICT,
  position SMALLINT NOT NULL CHECK (position BETWEEN 0 AND 2),
  data_url TEXT NOT NULL CHECK (length(data_url) BETWEEN 30 AND 2796240),
  PRIMARY KEY(request_id, position)
);
