CREATE TABLE IF NOT EXISTS base_node_relation (
    id BIGINT NOT NULL,
    create_time TIMESTAMP NOT NULL,
    update_time TIMESTAMP,
    graph_id BIGINT,
    graph_version INTEGER NOT NULL DEFAULT 1,
    from_node_id BIGINT NOT NULL,
    to_node_id BIGINT NOT NULL,
    relation TEXT,
    CONSTRAINT pk_base_node_relation PRIMARY KEY (id),
    CONSTRAINT chk_base_node_relation_graph_version CHECK (graph_version > 0)
);
