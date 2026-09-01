CREATE TABLE IF NOT EXISTS base_node_relation (
    id BIGINT NOT NULL,
    create_time TIMESTAMP NOT NULL,
    update_time TIMESTAMP,
    graph_id BIGINT,
    from_node_id BIGINT NOT NULL,
    to_node_id BIGINT NOT NULL,
    relation TEXT,
    CONSTRAINT pk_base_node_relation PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_base_node_relation_graph
    ON base_node_relation (graph_id);

CREATE INDEX IF NOT EXISTS idx_base_node_relation_from_node
    ON base_node_relation (from_node_id);

CREATE INDEX IF NOT EXISTS idx_base_node_relation_to_node
    ON base_node_relation (to_node_id);

CREATE INDEX IF NOT EXISTS idx_base_node_relation_graph_to_relation
    ON base_node_relation (graph_id, to_node_id, relation);

COMMENT ON TABLE base_node_relation IS '通用关系图有向边。';
COMMENT ON COLUMN base_node_relation.graph_id IS '所属关系图编号；空值表示未分区的默认关系图。';
COMMENT ON COLUMN base_node_relation.from_node_id IS '起始节点编号。';
COMMENT ON COLUMN base_node_relation.to_node_id IS '目标节点编号。';
COMMENT ON COLUMN base_node_relation.relation IS '关系类型。';
