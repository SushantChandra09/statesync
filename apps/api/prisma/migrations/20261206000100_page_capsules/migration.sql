CREATE TABLE "Capsule" (
    "id" UUID NOT NULL,
    "secretHash" TEXT NOT NULL,
    "site" TEXT NOT NULL,
    "state" JSONB NOT NULL DEFAULT '{}',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Capsule_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Capsule_expiresAt_idx" ON "Capsule"("expiresAt");

ALTER TABLE "Capsule" ENABLE ROW LEVEL SECURITY;
