-- Additive archive table. This migration does not delete or rewrite raw monitoring data.
CREATE TABLE "MonitoringCheckRollup" (
    "serviceId" INTEGER NOT NULL,
    "granularity" TEXT NOT NULL,
    "bucketStart" TIMESTAMP(3) NOT NULL,
    "status" "MonitoringStatus" NOT NULL,
    "sampleCount" BIGINT NOT NULL,
    "latencyCount" BIGINT NOT NULL,
    "latencySum" BIGINT NOT NULL,
    "minLatencyMs" INTEGER,
    "maxLatencyMs" INTEGER,
    CONSTRAINT "MonitoringCheckRollup_pkey" PRIMARY KEY ("serviceId", "granularity", "bucketStart", "status"),
    CONSTRAINT "MonitoringCheckRollup_granularity_check" CHECK ("granularity" IN ('hour', 'day')),
    CONSTRAINT "MonitoringCheckRollup_counts_check" CHECK ("sampleCount" > 0 AND "latencyCount" >= 0 AND "latencyCount" <= "sampleCount" AND "latencySum" >= 0)
);
CREATE INDEX "MonitoringCheckRollup_granularity_bucketStart_idx" ON "MonitoringCheckRollup"("granularity", "bucketStart");
ALTER TABLE "MonitoringCheckRollup" ADD CONSTRAINT "MonitoringCheckRollup_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "MonitoredService"("id") ON DELETE CASCADE ON UPDATE CASCADE;
