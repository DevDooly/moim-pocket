ALTER TABLE "MemberContact" ADD COLUMN "hipassRegistered" BOOLEAN NOT NULL DEFAULT false;

-- Only the original synthetic Tesla demonstrates an enrolled Hi-Pass vehicle.
UPDATE "MemberContact" SET "hipassRegistered" = 1, "version" = "version" + 1
WHERE "memberId" = 'demo-member-b'
  AND "vehicle" = '테슬라 2025년식 Model Y Premium RWD [KEA:441157719]';
