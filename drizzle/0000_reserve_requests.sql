CREATE TABLE `reserve_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`customer` text NOT NULL,
	`organization` text NOT NULL DEFAULT '',
	`phone` text NOT NULL,
	`regno` text NOT NULL DEFAULT '',
	`lift` text NOT NULL,
	`brand` text NOT NULL,
	`part` text NOT NULL,
	`code` text NOT NULL DEFAULT '',
	`qty` integer NOT NULL,
	`images` text NOT NULL,
	`status` text NOT NULL DEFAULT 'Шинэ хүсэлт',
	`stock` integer NOT NULL DEFAULT 0,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `reserve_requests_created_at_idx` ON `reserve_requests` (`created_at`);
