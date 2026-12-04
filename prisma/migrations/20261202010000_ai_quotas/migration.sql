-- AlterTable: per-decision AI call counters (quotas: 5 suggest calls, 1 verdict call).
-- Counted with `UPDATE … SET n = n + 1 WHERE n < limit`, so concurrent requests can't
-- overshoot, and a CHECK keeps the counters inside the limits whatever writes them.
ALTER TABLE "decision"
    ADD COLUMN "ai_suggest_calls" SMALLINT NOT NULL DEFAULT 0,
    ADD COLUMN "ai_verdict_calls" SMALLINT NOT NULL DEFAULT 0;

-- Checks
ALTER TABLE "decision"
    ADD CONSTRAINT "decision_ai_suggest_calls_check" CHECK ("ai_suggest_calls" BETWEEN 0 AND 5),
    ADD CONSTRAINT "decision_ai_verdict_calls_check" CHECK ("ai_verdict_calls" BETWEEN 0 AND 1);
