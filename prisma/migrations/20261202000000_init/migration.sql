-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "decision_category" AS ENUM ('food', 'activity', 'trip', 'custom');

-- CreateEnum
CREATE TYPE "decision_status" AS ENUM ('open', 'deciding', 'decided');

-- CreateEnum
CREATE TYPE "option_added_by" AS ENUM ('host', 'agent', 'voter');

-- CreateEnum
CREATE TYPE "explanation_source" AS ENUM ('agent', 'template');

-- CreateEnum
CREATE TYPE "event_kind" AS ENUM ('decision_created', 'vote_submitted', 'decided', 'receipt_viewed', 'receipt_shared', 'receipt_downloaded', 'start_own_clicked');

-- CreateTable
CREATE TABLE "decision" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "slug" CHAR(8) NOT NULL,
    "title" VARCHAR(80) NOT NULL,
    "category" "decision_category" NOT NULL,
    "context" VARCHAR(200),
    "host_token_hash" CHAR(64) NOT NULL,
    "status" "decision_status" NOT NULL DEFAULT 'open',
    "deadline_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "first_vote_at" TIMESTAMPTZ(3),
    "decided_at" TIMESTAMPTZ(3),

    CONSTRAINT "decision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "option" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "decision_id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "price_tier" SMALLINT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "position" SMALLINT NOT NULL DEFAULT 0,
    "added_by" "option_added_by" NOT NULL,
    "added_by_voter_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "option_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voter" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "decision_id" UUID NOT NULL,
    "display_name" VARCHAR(24) NOT NULL,
    "voter_token_hash" CHAR(64) NOT NULL,
    "max_price" SMALLINT,
    "dietary" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "note" VARCHAR(140),
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vote" (
    "voter_id" UUID NOT NULL,
    "option_id" UUID NOT NULL,
    "value" SMALLINT NOT NULL,

    CONSTRAINT "vote_pkey" PRIMARY KEY ("voter_id","option_id")
);

-- CreateTable
CREATE TABLE "veto" (
    "voter_id" UUID NOT NULL,
    "option_id" UUID NOT NULL,

    CONSTRAINT "veto_pkey" PRIMARY KEY ("voter_id")
);

-- CreateTable
CREATE TABLE "result" (
    "decision_id" UUID NOT NULL,
    "winner_option_id" UUID NOT NULL,
    "runner_up_option_id" UUID,
    "nobody_hates_it" BOOLEAN NOT NULL,
    "eliminated" JSONB NOT NULL DEFAULT '[]',
    "relaxations" JSONB NOT NULL DEFAULT '[]',
    "compromises" JSONB NOT NULL DEFAULT '[]',
    "scores" JSONB NOT NULL DEFAULT '[]',
    "explanation" TEXT NOT NULL,
    "explanation_source" "explanation_source" NOT NULL,
    "engine_version" VARCHAR(32) NOT NULL,

    CONSTRAINT "result_pkey" PRIMARY KEY ("decision_id")
);

-- CreateTable
CREATE TABLE "event" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "decision_id" UUID NOT NULL,
    "kind" "event_kind" NOT NULL,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "decision_slug_key" ON "decision"("slug");

-- CreateIndex
CREATE INDEX "decision_status_deadline_at_idx" ON "decision"("status", "deadline_at");

-- CreateIndex
CREATE INDEX "option_decision_id_idx" ON "option"("decision_id");

-- CreateIndex
CREATE INDEX "voter_decision_id_idx" ON "voter"("decision_id");

-- CreateIndex
CREATE UNIQUE INDEX "voter_decision_id_voter_token_hash_key" ON "voter"("decision_id", "voter_token_hash");

-- CreateIndex
CREATE INDEX "event_decision_id_kind_idx" ON "event"("decision_id", "kind");

-- CreateIndex
CREATE INDEX "event_kind_created_at_idx" ON "event"("kind", "created_at");

-- AddForeignKey
ALTER TABLE "option" ADD CONSTRAINT "option_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "decision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "option" ADD CONSTRAINT "option_added_by_voter_id_fkey" FOREIGN KEY ("added_by_voter_id") REFERENCES "voter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voter" ADD CONSTRAINT "voter_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "decision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vote" ADD CONSTRAINT "vote_voter_id_fkey" FOREIGN KEY ("voter_id") REFERENCES "voter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vote" ADD CONSTRAINT "vote_option_id_fkey" FOREIGN KEY ("option_id") REFERENCES "option"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "veto" ADD CONSTRAINT "veto_voter_id_fkey" FOREIGN KEY ("voter_id") REFERENCES "voter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "veto" ADD CONSTRAINT "veto_option_id_fkey" FOREIGN KEY ("option_id") REFERENCES "option"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "result" ADD CONSTRAINT "result_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "decision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "result" ADD CONSTRAINT "result_winner_option_id_fkey" FOREIGN KEY ("winner_option_id") REFERENCES "option"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "result" ADD CONSTRAINT "result_runner_up_option_id_fkey" FOREIGN KEY ("runner_up_option_id") REFERENCES "option"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "event" ADD CONSTRAINT "event_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "decision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Checks
-- Prisma can't express CHECK constraints and ignores them when diffing, so they are
-- written by hand here and survive later `prisma migrate dev` runs.

-- Slugs use the unambiguous alphabet in src/lib/tokens.ts: 2-9 and a-z minus l and o.
ALTER TABLE "decision" ADD CONSTRAINT "decision_slug_check" CHECK ("slug" ~ '^[2-9a-km-np-z]{8}$');
ALTER TABLE "decision" ADD CONSTRAINT "decision_title_check" CHECK (btrim("title") <> '');
-- Only ever a SHA-256 hex digest, never a raw token.
ALTER TABLE "decision" ADD CONSTRAINT "decision_host_token_hash_check" CHECK ("host_token_hash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "decision" ADD CONSTRAINT "decision_decided_at_check" CHECK (("status" = 'decided') = ("decided_at" IS NOT NULL));

ALTER TABLE "option" ADD CONSTRAINT "option_name_check" CHECK (btrim("name") <> '');
ALTER TABLE "option" ADD CONSTRAINT "option_price_tier_check" CHECK ("price_tier" BETWEEN 1 AND 4);
ALTER TABLE "option" ADD CONSTRAINT "option_tags_check" CHECK ("tags" IS NOT NULL);
ALTER TABLE "option" ADD CONSTRAINT "option_added_by_voter_check" CHECK ("added_by" = 'voter' OR "added_by_voter_id" IS NULL);

ALTER TABLE "voter" ADD CONSTRAINT "voter_display_name_check" CHECK (btrim("display_name") <> '');
ALTER TABLE "voter" ADD CONSTRAINT "voter_voter_token_hash_check" CHECK ("voter_token_hash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "voter" ADD CONSTRAINT "voter_max_price_check" CHECK ("max_price" BETWEEN 1 AND 4);
ALTER TABLE "voter" ADD CONSTRAINT "voter_dietary_check" CHECK ("dietary" IS NOT NULL);

ALTER TABLE "vote" ADD CONSTRAINT "vote_value_check" CHECK ("value" IN (-1, 0, 1));

ALTER TABLE "result" ADD CONSTRAINT "result_runner_up_check" CHECK ("runner_up_option_id" IS DISTINCT FROM "winner_option_id");
