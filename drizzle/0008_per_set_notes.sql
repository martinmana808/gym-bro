CREATE TABLE "set_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"set_number" integer NOT NULL,
	"note" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "set_notes" ADD CONSTRAINT "set_notes_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "set_notes" ADD CONSTRAINT "set_notes_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "set_notes_unique_set" ON "set_notes" USING btree ("session_id","exercise_id","set_number");--> statement-breakpoint
-- Carry every per-exercise note across onto set 1 of the same exercise, so no
-- note is lost. session_notes itself is left in place, untouched, as a backup.
INSERT INTO "set_notes" ("session_id", "exercise_id", "set_number", "note")
SELECT "session_id", "exercise_id", 1, "note" FROM "session_notes"
ON CONFLICT ("session_id", "exercise_id", "set_number") DO NOTHING;
