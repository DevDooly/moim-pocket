-- Extend the November demo in place. Keep the original event IDs, albums and votes.
ALTER TABLE "Event" ADD COLUMN "address" TEXT;

CREATE TABLE "TreasurerLink" (
  "adminId" TEXT PRIMARY KEY NOT NULL REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "memberId" TEXT NOT NULL REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TreasurerLink_memberId_key" ON "TreasurerLink" ("memberId");

CREATE TABLE "PollSchedule" (
  "pollId" TEXT PRIMARY KEY NOT NULL REFERENCES "Poll"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "isTravel" INTEGER NOT NULL,
  "eventId" TEXT REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PollSchedule_eventId_key" ON "PollSchedule" ("eventId");

CREATE TABLE "MemberContact" (
  "memberId" TEXT PRIMARY KEY NOT NULL REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "realName" TEXT NOT NULL DEFAULT '',
  "vehicle" TEXT NOT NULL DEFAULT '',
  "address" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "bank" TEXT NOT NULL,
  "account" TEXT NOT NULL,
  "holder" TEXT NOT NULL,
  "region" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE "MemberCredential" (
  "memberId" TEXT PRIMARY KEY NOT NULL REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "pinHash" TEXT,
  "temporaryUntil" TEXT
);

CREATE TABLE "TripSettlement" (
  "eventId" TEXT PRIMARY KEY NOT NULL REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "data" TEXT NOT NULL CHECK (json_valid("data")),
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TEXT NOT NULL
);

CREATE TABLE "DemoWrite" (
  "id" INTEGER PRIMARY KEY CHECK ("id" = 1),
  "owner" TEXT NOT NULL,
  "expires" INTEGER NOT NULL
);

CREATE TABLE "DemoSession" (
  "digest" TEXT PRIMARY KEY NOT NULL,
  "expires" INTEGER NOT NULL,
  "memberId" TEXT REFERENCES "Member"("id") ON DELETE CASCADE,
  "adminId" TEXT REFERENCES "Member"("id") ON DELETE CASCADE,
  "isAdmin" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "DemoSession_expires" ON "DemoSession" ("expires");

-- Only the original synthetic accounts get public demo credentials and city halls.
INSERT INTO "MemberCredential" ("memberId", "pinHash")
SELECT "id", 'demo:public' FROM "Member"
WHERE "id" IN ('demo-member-a', 'demo-member-b', 'demo-member-c') AND "role" = 'MEMBER';

WITH samples(id, region, address) AS (
  VALUES ('demo-admin',    '서울', '서울특별시 중구 세종대로 110'),
         ('demo-member-a', '수원', '경기도 수원시 팔달구 효원로 241'),
         ('demo-member-b', '인천', '인천광역시 남동구 정각로 29'),
         ('demo-member-c', '대전', '대전광역시 서구 둔산로 100')
)
INSERT INTO "MemberContact" ("memberId", "realName", "region", "address", "phone", "bank", "account", "holder")
SELECT m.id, m.name, s.region, s.address, '', '', '', ''
FROM samples s JOIN "Member" m ON m.id = s.id;
