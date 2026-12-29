-- The initial November fixture used a placeholder that cannot be routed.
UPDATE "Event" SET "location" = '서울숲', "address" = '서울특별시 성동구 뚝섬로 273'
WHERE "id" = 'demo-event' AND "title" = '가상 모임 산책' AND "location" = '체험 장소'
  AND COALESCE("address", '') = ''
  AND NOT EXISTS (SELECT 1 FROM "TripSettlement" WHERE "eventId" = 'demo-event');

-- Use automatic map lookup for the original untouched city-hall examples.
WITH samples(id, region, address) AS (
  VALUES ('demo-admin',    '서울', '서울특별시 중구 세종대로 110'),
         ('demo-member-a', '수원', '경기도 수원시 팔달구 효원로 241'),
         ('demo-member-b', '인천', '인천광역시 남동구 정각로 29'),
         ('demo-member-c', '대전', '대전광역시 서구 둔산로 100')
)
UPDATE "MemberContact" SET "region" = '', "version" = "version" + 1
WHERE "version" = 1 AND ("memberId", "region", "address") IN (SELECT id, region, address FROM samples);
