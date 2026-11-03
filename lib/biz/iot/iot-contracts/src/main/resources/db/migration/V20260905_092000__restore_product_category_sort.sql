ALTER TABLE iot_product_category
    ADD COLUMN IF NOT EXISTS sort INTEGER;

WITH current_graph AS (
    SELECT COALESCE(MAX(graph_version), 1) AS graph_version
    FROM base_node_relation
    WHERE graph_id IS NULL
      AND relation = 'contains'
), category_parent AS (
    SELECT category.id, MIN(relation.from_node_id) AS parent_id
    FROM iot_product_category category
    CROSS JOIN current_graph graph
    LEFT JOIN base_node_relation relation
        ON relation.to_node_id = category.id
        AND relation.graph_id IS NULL
        AND relation.graph_version = graph.graph_version
        AND relation.relation = 'contains'
    GROUP BY category.id
), ranked AS (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY parent_id ORDER BY id)::INTEGER AS sort
    FROM category_parent
)
UPDATE iot_product_category category
SET sort = ranked.sort
FROM ranked
WHERE category.id = ranked.id
  AND category.sort IS NULL;

COMMENT ON COLUMN iot_product_category.sort IS '同级分类排序值。';
