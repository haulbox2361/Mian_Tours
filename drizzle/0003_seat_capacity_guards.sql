-- Defence in depth for seat capacity. The application already locks the tour row and checks capacity,
-- but the database itself must make overselling impossible (manual SQL, bugs, future code paths).

-- A booking may only enter (or stay in) a seat-consuming status if confirmed seats still fit the tour capacity.
CREATE OR REPLACE FUNCTION enforce_tour_seat_capacity() RETURNS trigger AS $$
DECLARE
  cap integer;
  used integer;
BEGIN
  IF NEW.status NOT IN ('confirmed', 'completed') THEN
    RETURN NEW;
  END IF;
  -- Serialise concurrent confirmations for the same tour.
  SELECT total_seats INTO cap FROM scheduled_tours WHERE id = NEW.scheduled_tour_id FOR UPDATE;
  SELECT COALESCE(SUM(seats), 0) INTO used
    FROM scheduled_tour_bookings
   WHERE scheduled_tour_id = NEW.scheduled_tour_id
     AND status IN ('confirmed', 'completed')
     AND id <> NEW.id;
  IF used + NEW.seats > cap THEN
    RAISE EXCEPTION 'seat_capacity_exceeded'
      USING ERRCODE = 'check_violation',
            DETAIL = format('capacity %s, already used %s, requested %s', cap, used, NEW.seats);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER trg_enforce_seat_capacity
  BEFORE INSERT OR UPDATE OF status, seats, scheduled_tour_id ON scheduled_tour_bookings
  FOR EACH ROW EXECUTE FUNCTION enforce_tour_seat_capacity();
--> statement-breakpoint
-- Capacity can never be reduced below the seats already confirmed.
CREATE OR REPLACE FUNCTION enforce_tour_capacity_not_below_used() RETURNS trigger AS $$
DECLARE
  used integer;
BEGIN
  IF NEW.total_seats >= OLD.total_seats THEN
    RETURN NEW;
  END IF;
  SELECT COALESCE(SUM(seats), 0) INTO used
    FROM scheduled_tour_bookings
   WHERE scheduled_tour_id = NEW.id AND status IN ('confirmed', 'completed');
  IF NEW.total_seats < used THEN
    RAISE EXCEPTION 'capacity_below_confirmed_seats'
      USING ERRCODE = 'check_violation',
            DETAIL = format('confirmed seats %s, requested capacity %s', used, NEW.total_seats);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER trg_enforce_capacity_floor
  BEFORE UPDATE OF total_seats ON scheduled_tours
  FOR EACH ROW EXECUTE FUNCTION enforce_tour_capacity_not_below_used();
