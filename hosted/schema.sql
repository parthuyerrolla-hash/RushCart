CREATE TABLE `sales` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`network` text NOT NULL,
	`product` integer NOT NULL,
	`created` integer NOT NULL,
	`paid` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `recent` ON `sales` (`created`);--> statement-breakpoint
CREATE INDEX `buyer` ON `sales` (`owner`,`product`);--> statement-breakpoint
CREATE INDEX `network` ON `sales` (`network`,`created`);