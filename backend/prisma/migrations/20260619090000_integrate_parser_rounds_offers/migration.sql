-- Job: interview-round cap + opt-in auto-reject
ALTER TABLE "Job" ADD COLUMN "maxInterviewRounds" INTEGER NOT NULL DEFAULT 2;
ALTER TABLE "Job" ADD COLUMN "autoRejectBelow" BOOLEAN NOT NULL DEFAULT false;

-- Candidate: structured data from the resume-parser microservice
ALTER TABLE "Candidate" ADD COLUMN "parsedData" TEXT;
ALTER TABLE "Candidate" ADD COLUMN "parserSource" TEXT;

-- Offer: automated offer letters
CREATE TABLE "Offer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "applicationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "title" TEXT NOT NULL,
    "salary" TEXT,
    "startDate" DATETIME,
    "expiresAt" DATETIME,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "generatedBy" TEXT NOT NULL DEFAULT 'AUTO',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Offer_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- One offer per application
CREATE UNIQUE INDEX "Offer_applicationId_key" ON "Offer"("applicationId");
