CREATE TABLE IF NOT EXISTS "patrol_route_do_route_point_mapping" (
  "patrol_route_do_id" BIGINT NOT NULL,
  "iot_patrol_point_do_id" BIGINT NOT NULL,
  PRIMARY KEY ("patrol_route_do_id", "iot_patrol_point_do_id")
);
ALTER TABLE "patrol_route_do_route_point_mapping" ADD COLUMN IF NOT EXISTS "patrol_route_do_id" BIGINT NOT NULL;
ALTER TABLE "patrol_route_do_route_point_mapping" ADD COLUMN IF NOT EXISTS "iot_patrol_point_do_id" BIGINT NOT NULL;
