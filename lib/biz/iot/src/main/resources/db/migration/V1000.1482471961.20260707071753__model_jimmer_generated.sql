ALTER TABLE "iot_device" ALTER COLUMN "area_id" TYPE BIGINT;
ALTER TABLE "iot_device" ALTER COLUMN "area_id" DROP NOT NULL;
ALTER TABLE "iot_maintenance_work_order" ALTER COLUMN "maintenance_type" TYPE VARCHAR(255);
ALTER TABLE "iot_maintenance_work_order" ALTER COLUMN "maintenance_type" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_type" TYPE VARCHAR(255);
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_type" SET NOT NULL;
