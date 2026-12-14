ALTER TABLE visit_requests
  ADD COLUMN confirmed_visit_at timestamp,
  ADD COLUMN visit_host_id bigint,
  ADD COLUMN proposed_visit_at timestamp,
  ADD COLUMN proposed_visit_host_id bigint,
  ADD COLUMN visit_proposal_id uuid,
  ADD CONSTRAINT visit_proposal_complete CHECK (
    num_nonnulls(visit_proposal_id, proposed_visit_host_id, proposed_visit_at) IN (0, 3)
  );

-- Native range operators enforce 30-minute appointments with no extension.
-- Existing approvals stay in place and continue to occupy their original slots.
ALTER TABLE visit_requests
  ADD CONSTRAINT visits_host_schedule EXCLUDE USING gist (
    int8range(visit_host_id, visit_host_id, '[]') WITH &&,
    tsrange(confirmed_visit_at, confirmed_visit_at + interval '30 minutes', '[)') WITH &&
  ) WHERE (status = 'approved' AND confirmed_visit_at IS NOT NULL),
  ADD CONSTRAINT visits_room_schedule EXCLUDE USING gist (
    int8range(room_id, room_id, '[]') WITH &&,
    tsrange(confirmed_visit_at, confirmed_visit_at + interval '30 minutes', '[)') WITH &&
  ) WHERE (status = 'approved' AND confirmed_visit_at IS NOT NULL);

CREATE INDEX visit_legacy_schedule_idx ON visit_requests ((preferred_visit_date + preferred_visit_time))
  WHERE status = 'approved' AND confirmed_visit_at IS NULL;

CREATE FUNCTION visit_slot_is_booked(visit_id bigint, host_id bigint, visit_room_id bigint, starts_at timestamp)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM visit_requests v
    JOIN rooms r ON r.id = v.room_id
    JOIN boarding_houses bh ON bh.id = r.boarding_house_id
    WHERE v.id <> visit_id AND v.status = 'approved'
      AND (COALESCE(v.visit_host_id, bh.owner_id) = host_id OR v.room_id = visit_room_id)
      AND COALESCE(v.confirmed_visit_at, v.preferred_visit_date + v.preferred_visit_time)
          > starts_at - interval '30 minutes'
      AND COALESCE(v.confirmed_visit_at, v.preferred_visit_date + v.preferred_visit_time)
          < starts_at + interval '30 minutes'
  )
$$;

CREATE FUNCTION enforce_visit_schedule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status NOT IN ('pending', 'approved') THEN
    NEW.visit_proposal_id := NULL;
    NEW.proposed_visit_at := NULL;
    NEW.proposed_visit_host_id := NULL;
  END IF;

  IF NEW.status <> 'approved' THEN
    NEW.confirmed_visit_at := NULL;
    NEW.visit_host_id := NULL;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'approved'
    AND ROW(OLD.confirmed_visit_at, OLD.visit_host_id, OLD.room_id, OLD.preferred_visit_date, OLD.preferred_visit_time)
      IS NOT DISTINCT FROM
        ROW(NEW.confirmed_visit_at, NEW.visit_host_id, NEW.room_id, NEW.preferred_visit_date, NEW.preferred_visit_time)
  THEN
    RETURN NEW;
  END IF;

  NEW.confirmed_visit_at := COALESCE(NEW.confirmed_visit_at, NEW.preferred_visit_date + NEW.preferred_visit_time);
  IF NEW.visit_host_id IS NULL THEN
    SELECT bh.owner_id INTO NEW.visit_host_id FROM rooms r JOIN boarding_houses bh ON bh.id = r.boarding_house_id
      WHERE r.id = NEW.room_id;
  END IF;

  IF NEW.confirmed_visit_at IS NULL OR NEW.visit_host_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'visits_schedule_required',
      MESSAGE = 'A confirmed visit needs a date, time and host.';
  END IF;
  IF visit_slot_is_booked(NEW.id, NEW.visit_host_id, NEW.room_id, NEW.confirmed_visit_at) THEN
    RAISE EXCEPTION USING ERRCODE = '23P01', CONSTRAINT = 'visits_host_schedule',
      MESSAGE = 'The visit overlaps an approved appointment.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER visit_schedule_check
BEFORE INSERT OR UPDATE OF status, room_id, visit_host_id, confirmed_visit_at, preferred_visit_date, preferred_visit_time
ON visit_requests FOR EACH ROW EXECUTE FUNCTION enforce_visit_schedule();
