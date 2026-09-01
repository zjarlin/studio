ALTER TABLE base_node_relation
    ADD COLUMN IF NOT EXISTS graph_version INTEGER;

UPDATE base_node_relation
SET graph_version = 1
WHERE graph_version IS NULL OR graph_version <= 0;

ALTER TABLE base_node_relation
    ALTER COLUMN graph_version SET DEFAULT 1,
    ALTER COLUMN graph_version SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'chk_base_node_relation_graph_version'
          AND conrelid = 'base_node_relation'::REGCLASS
    ) THEN
        ALTER TABLE base_node_relation
            ADD CONSTRAINT chk_base_node_relation_graph_version CHECK (graph_version > 0);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_base_node_relation_graph_version
    ON base_node_relation (graph_id, graph_version);

COMMENT ON COLUMN base_node_relation.graph_version IS '关系图布局版本。';
