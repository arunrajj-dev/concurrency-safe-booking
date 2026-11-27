BEGIN;
CREATE TYPE booking_status AS ENUM ('pending', 'confirmed', 'cancelled', 'completed');
CREATE TABLE customers (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX customers_email_key ON customers (email);
CREATE TABLE technicians (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE bookings (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  technician_id uuid NOT NULL REFERENCES technicians(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  start_time timestamptz(3) NOT NULL,
  end_time timestamptz(3) NOT NULL,
  status booking_status NOT NULL DEFAULT 'confirmed',
  idempotency_key varchar(128),
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz(3) NOT NULL,
  CONSTRAINT valid_booking_interval CHECK (end_time > start_time)
);
CREATE INDEX bookings_technician_id_start_time_id_idx ON bookings (technician_id, start_time, id);
CREATE INDEX bookings_customer_id_start_time_id_idx ON bookings (customer_id, start_time, id);
CREATE INDEX bookings_start_time_id_idx ON bookings (start_time, id);
CREATE TABLE idempotency_records (
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  key varchar(128) NOT NULL,
  fingerprint char(64) NOT NULL,
  response jsonb,
  created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (customer_id, key)
);
COMMIT;
