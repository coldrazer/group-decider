-- Runs once, when the docker volume is first initialised.
-- Tests get their own database so `npm test` can wipe it freely.
CREATE DATABASE group_decider_test OWNER group_decider;
