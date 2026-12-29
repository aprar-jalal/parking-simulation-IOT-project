-- Give the two REAL RFID cards to two users, so the gate (Node-RED) knows whose card it is.
-- Run in pgAdmin: Query Tool on the SmartParking database, then Execute (F5).
-- By default: real card 1 -> the 1st account (lowest id), real card 2 -> the 2nd account.
-- To choose other people, change the two "id = (...)" parts to e.g.  university_id = '12345678'

BEGIN;

UPDATE users SET rfid_uid = '10:6A:81:5C'
WHERE id = (SELECT id FROM users ORDER BY id LIMIT 1 OFFSET 0);

UPDATE users SET rfid_uid = '0E:28:45:07'
WHERE id = (SELECT id FROM users ORDER BY id LIMIT 1 OFFSET 1);

COMMIT;

-- check: who has which card now
SELECT id, university_id, full_name, status, rfid_uid, car_plate FROM users ORDER BY id;
