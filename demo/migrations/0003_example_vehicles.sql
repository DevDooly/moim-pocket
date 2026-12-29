-- Supply catalog-backed vehicles only for the four blank demo profiles.
-- Keep visitor edits, attendance and saved trip calculations unchanged.
WITH examples(id, vehicle) AS (
  VALUES ('demo-admin', '현대 2025년식 아반떼(PE) 1.6 가솔린 15인치 타이어(25MY) [KEA:441157212]'),
         ('demo-member-a', '기아 쏘렌토 2025년식 · 경유 · 14.3 km/L [KEA:GROUP]'),
         ('demo-member-b', '테슬라 2025년식 Model Y Premium RWD [KEA:441157719]'),
         ('demo-member-c', '르노코리아 QM6 2025년식 · LPG · 8.9 km/L [KEA:GROUP]')
)
UPDATE "MemberContact"
SET "vehicle" = (SELECT vehicle FROM examples WHERE id = "MemberContact"."memberId"),
    "version" = "version" + 1
WHERE "memberId" IN (SELECT id FROM examples) AND TRIM("vehicle") = '';
