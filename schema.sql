-- Smart University Parking - PostgreSQL schema
-- Run in pgAdmin: Query Tool on the 'parking' database, then Execute (F5)

BEGIN;

-- login role the app (Node-RED) will use; set its password in pgAdmin: Login/Group Roles > parking > Properties > Definition
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'parking') THEN
    CREATE ROLE parking LOGIN;
  END IF;
END $$;

CREATE TYPE user_role   AS ENUM ('doctor','admin');
CREATE TYPE user_status AS ENUM ('pending','approved','rejected');

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  university_id VARCHAR(20) UNIQUE NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role user_role DEFAULT 'doctor',
  status user_status DEFAULT 'pending',
  rfid_uid VARCHAR(20) UNIQUE,
  created_at TIMESTAMP DEFAULT NOW(),
  approved_by INT REFERENCES users(id),
  approved_at TIMESTAMP
);

CREATE TABLE parking_events (
  id BIGSERIAL PRIMARY KEY,
  spot_id VARCHAR(5),
  status VARCHAR(10),
  distance REAL,
  ts TIMESTAMP DEFAULT NOW()
);
CREATE INDEX idx_pe_ts   ON parking_events(ts);
CREATE INDEX idx_pe_spot ON parking_events(spot_id);

CREATE TABLE gate_log (
  id BIGSERIAL PRIMARY KEY,
  rfid_uid VARCHAR(20),
  user_id INT REFERENCES users(id),
  result VARCHAR(20),   -- opened / denied_card / denied_full
  ts TIMESTAMP DEFAULT NOW()
);

CREATE TABLE failure_log (
  id SERIAL PRIMARY KEY,
  component VARCHAR(30),
  type VARCHAR(30),
  detected_at TIMESTAMP DEFAULT NOW(),
  resolved_at TIMESTAMP,
  action_taken VARCHAR(100)
);

GRANT USAGE ON SCHEMA public TO parking;
GRANT ALL ON ALL TABLES IN SCHEMA public TO parking;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO parking;

COMMIT;
