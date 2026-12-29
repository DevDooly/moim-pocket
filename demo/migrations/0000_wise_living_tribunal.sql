CREATE TABLE `Album` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`eventId` text,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')) NOT NULL,
	FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON UPDATE cascade ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `Comment` (
	`id` text PRIMARY KEY NOT NULL,
	`content` text NOT NULL,
	`postId` text NOT NULL,
	`authorId` text NOT NULL,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')) NOT NULL,
	FOREIGN KEY (`postId`) REFERENCES `Post`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`authorId`) REFERENCES `Member`(`id`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `DuesRecord` (
	`id` text PRIMARY KEY NOT NULL,
	`year` integer NOT NULL,
	`month` integer NOT NULL,
	`status` text NOT NULL,
	`amount` integer DEFAULT 0 NOT NULL,
	`memberId` text NOT NULL,
	`updatedAt` text NOT NULL,
	FOREIGN KEY (`memberId`) REFERENCES `Member`(`id`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `DuesRecord_year_month_memberId_key` ON `DuesRecord` (`year`,`month`,`memberId`);--> statement-breakpoint
CREATE TABLE `EventRsvp` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`eventId` text NOT NULL,
	`memberId` text NOT NULL,
	FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`memberId`) REFERENCES `Member`(`id`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `EventRsvp_eventId_memberId_key` ON `EventRsvp` (`eventId`,`memberId`);--> statement-breakpoint
CREATE TABLE `Event` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`location` text,
	`startAt` text NOT NULL,
	`endAt` text,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `GroupSetting` (
	`id` text PRIMARY KEY DEFAULT 'default' NOT NULL,
	`groupName` text DEFAULT '우리계모임' NOT NULL,
	`bankAccount` text DEFAULT '' NOT NULL,
	`monthlyFee` integer DEFAULT 30000 NOT NULL,
	`rulesMarkdown` text DEFAULT '모임 회칙을 작성해주세요.' NOT NULL,
	`excelPassword` text DEFAULT '' NOT NULL,
	`imapHost` text DEFAULT 'imap.naver.com' NOT NULL,
	`imapPort` integer DEFAULT 993 NOT NULL,
	`imapUser` text DEFAULT '' NOT NULL,
	`imapPass` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `Member` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`role` text DEFAULT 'MEMBER' NOT NULL,
	`isActive` integer DEFAULT true NOT NULL,
	`joinedAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `Photo` (
	`id` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`caption` text,
	`albumId` text NOT NULL,
	`uploaderId` text NOT NULL,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')) NOT NULL,
	FOREIGN KEY (`albumId`) REFERENCES `Album`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`uploaderId`) REFERENCES `Member`(`id`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `PollOption` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`pollId` text NOT NULL,
	FOREIGN KEY (`pollId`) REFERENCES `Poll`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `PollVote` (
	`id` text PRIMARY KEY NOT NULL,
	`optionId` text NOT NULL,
	`memberId` text NOT NULL,
	FOREIGN KEY (`optionId`) REFERENCES `PollOption`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`memberId`) REFERENCES `Member`(`id`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `PollVote_optionId_memberId_key` ON `PollVote` (`optionId`,`memberId`);--> statement-breakpoint
CREATE TABLE `Poll` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`allowMultiple` integer DEFAULT false NOT NULL,
	`allowAddOption` integer DEFAULT true NOT NULL,
	`isClosed` integer DEFAULT false NOT NULL,
	`closesAt` text,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `Post` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`isNotice` integer DEFAULT false NOT NULL,
	`imageUrl` text,
	`likes` integer DEFAULT 0 NOT NULL,
	`authorId` text NOT NULL,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')) NOT NULL,
	FOREIGN KEY (`authorId`) REFERENCES `Member`(`id`) ON UPDATE cascade ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `Transaction` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`type` text NOT NULL,
	`category` text NOT NULL,
	`amount` integer NOT NULL,
	`description` text NOT NULL,
	`receiptUrl` text,
	`sourceType` text DEFAULT 'MANUAL' NOT NULL,
	`uniqueHash` text,
	`memberId` text,
	`eventId` text,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%f+00:00', 'now')) NOT NULL,
	FOREIGN KEY (`memberId`) REFERENCES `Member`(`id`) ON UPDATE cascade ON DELETE set null,
	FOREIGN KEY (`eventId`) REFERENCES `Event`(`id`) ON UPDATE cascade ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `Transaction_uniqueHash_key` ON `Transaction` (`uniqueHash`);