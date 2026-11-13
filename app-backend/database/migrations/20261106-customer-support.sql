CREATE TABLE IF NOT EXISTS support_tickets (
  id BIGSERIAL PRIMARY KEY,
  requester_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  client_request_id UUID NOT NULL,
  subject VARCHAR(120) NOT NULL,
  category VARCHAR(24) NOT NULL CHECK(category IN ('account','payments','booking_lease','property','technical','other')),
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved')),
  related_type VARCHAR(16) CHECK(related_type IN ('booking','payment','lease','property')),
  related_id BIGINT,
  related_label TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(requester_id,client_request_id),
  CHECK((related_type IS NULL)=(related_id IS NULL))
);
CREATE INDEX IF NOT EXISTS support_tickets_requester ON support_tickets(requester_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS support_messages (
  id BIGSERIAL PRIMARY KEY,
  ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sender_role VARCHAR(16) NOT NULL CHECK(sender_role IN ('tenant','owner','admin')),
  client_request_id UUID NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  internal BOOLEAN NOT NULL DEFAULT FALSE,
  from_status VARCHAR(20),
  to_status VARCHAR(20),
  photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(ticket_id,sender_id,client_request_id)
);
CREATE INDEX IF NOT EXISTS support_messages_ticket ON support_messages(ticket_id,id);
CREATE TABLE IF NOT EXISTS support_reads (
  ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_message_id BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY(ticket_id,user_id)
);
