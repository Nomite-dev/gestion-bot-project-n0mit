-- V2-50 : essai temporaire unique par extension et serveur.
ALTER TABLE "guild_extension_states"
    ADD COLUMN "trialUsed" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "trialStartedAt" TIMESTAMP(3),
    ADD COLUMN "trialExpiresAt" TIMESTAMP(3);
