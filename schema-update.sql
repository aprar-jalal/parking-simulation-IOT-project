-- Run once in pgAdmin (Query Tool on SmartParking) as postgres.
-- Adds a mock car plate to every user and a mock card to users without one.

ALTER TABLE users ADD COLUMN IF NOT EXISTS car_plate VARCHAR(12) UNIQUE;

-- mock card like 4A:7F:12:C3 for users that have none
UPDATE users
SET rfid_uid = upper(substr(md5(random()::text), 1, 2) || ':' || substr(md5(random()::text), 1, 2) || ':' ||
                     substr(md5(random()::text), 1, 2) || ':' || substr(md5(random()::text), 1, 2))
WHERE rfid_uid IS NULL;

-- mock plate like NA-4821 for users that have none
UPDATE users
SET car_plate = chr(65 + floor(random() * 26)::int) || chr(65 + floor(random() * 26)::int) || '-' ||
                (1000 + floor(random() * 9000)::int)::text
WHERE car_plate IS NULL;

SELECT university_id, full_name, status, car_plate FROM users ORDER BY id;
