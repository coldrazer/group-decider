-- AlterEnum: a browser reports opening a ballot link, so the dashboard can show how many
-- people joined as well as how many voted. (Adding an enum value is allowed inside a
-- transaction since Postgres 12; nothing in this migration uses it.)
ALTER TYPE "event_kind" ADD VALUE IF NOT EXISTS 'ballot_opened';

-- CreateIndex: the 7-day stats select decisions by creation time (src/lib/stats.ts).
CREATE INDEX "decision_created_at_idx" ON "decision"("created_at");
