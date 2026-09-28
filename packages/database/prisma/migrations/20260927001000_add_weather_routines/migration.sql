ALTER TYPE "InformationRoutineType" ADD VALUE 'WEATHER';

ALTER TABLE "InformationRoutine"
ADD COLUMN "location" TEXT,
ADD COLUMN "latitude" DOUBLE PRECISION,
ADD COLUMN "longitude" DOUBLE PRECISION;
