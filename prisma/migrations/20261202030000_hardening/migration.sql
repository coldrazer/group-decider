-- CreateTable: fixed-window request counters for the rate limits (src/server/rate-limit.ts).
-- One row per key and window; `hits` is bumped with INSERT … ON CONFLICT … RETURNING, so
-- concurrent requests, and several app instances, count against the same budget.
CREATE TABLE "rate_limit" (
    "key" VARCHAR(200) NOT NULL,
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "hits" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "rate_limit_pkey" PRIMARY KEY ("key","window_start")
);

-- CreateIndex: pruning old windows.
CREATE INDEX "rate_limit_window_start_idx" ON "rate_limit"("window_start");

-- CreateTable: AI calls and tokens per UTC day (src/server/ai-usage.ts): the daily cap and
-- the logged spend estimate.
CREATE TABLE "ai_usage" (
    "day" DATE NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" BIGINT NOT NULL DEFAULT 0,
    "output_tokens" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("day")
);

-- Checks
ALTER TABLE "rate_limit" ADD CONSTRAINT "rate_limit_hits_check" CHECK ("hits" >= 0);
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_counts_check"
    CHECK ("calls" >= 0 AND "input_tokens" >= 0 AND "output_tokens" >= 0);
