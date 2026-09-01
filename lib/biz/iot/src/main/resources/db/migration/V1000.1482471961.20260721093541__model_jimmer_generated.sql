ALTER TABLE "iot_fault_alarm" ALTER COLUMN "trigger_source" DROP DEFAULT;
ALTER TABLE "iot_fault_alarm"
  ALTER COLUMN "trigger_source" TYPE VARCHAR(255)
  USING "trigger_source"::VARCHAR(255);
