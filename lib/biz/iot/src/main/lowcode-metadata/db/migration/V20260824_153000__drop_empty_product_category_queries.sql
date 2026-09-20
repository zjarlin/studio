-- 删除树属性改为继承后失去全部条件的查询。
DELETE FROM lowcode_query query
USING lowcode_model model
WHERE query.model_id = model.id
  AND model.model_code = 'iotProductCategory'
  AND NOT EXISTS (
      SELECT 1
      FROM lowcode_query_condition condition
      WHERE condition.query_id = query.id
  );
