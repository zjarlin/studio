-- 巡检路线关联沿用已有历史表，避免生成另一套重复映射表。
UPDATE lowcode_relation relation
SET join_table = 'patrol_route_route_point_mapping',
    join_table_join_column = 'patrol_route_id',
    join_table_inverse_column = 'iot_patrol_point_id'
FROM lowcode_model model
WHERE relation.model_id = model.id
  AND model.model_code = 'iotPatrolRoute'
  AND relation.relation_code = 'routePoints';
