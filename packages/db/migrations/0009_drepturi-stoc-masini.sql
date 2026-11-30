-- Modulele noi „Stoc” și „Mașini”: colegii cu rol primesc bifele presetării lor (ROLE_PRESETS din
-- @mateka/core/permissions). Administratorii văd tot prin is_admin; la „altfel” bifează administratorul.
UPDATE "users" SET "permissions" = "permissions" || '{"stoc": {"read": true}}'::jsonb WHERE "role" = 'vanzari';--> statement-breakpoint
UPDATE "users" SET "permissions" = "permissions" || '{"stoc": {"read": true, "create": true, "update": true, "delete": true}, "flota": {"read": true}}'::jsonb WHERE "role" = 'depozit';--> statement-breakpoint
UPDATE "users" SET "permissions" = "permissions" || '{"stoc": {"read": true}, "flota": {"read": true}}'::jsonb WHERE "role" = 'vede';
