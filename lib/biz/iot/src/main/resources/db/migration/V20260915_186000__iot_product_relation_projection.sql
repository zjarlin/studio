-- Typed CRUD and the assembly use the same device/product relation. The old product_id
-- column remains an import archive and is no longer mapped by the application.
CREATE VIEW iot_device_product_link AS
SELECT d.source_id AS device_id,p.source_id AS product_id
FROM iot_node_link l JOIN iot_node d ON d.id=l.from_node_id JOIN iot_node p ON p.id=l.to_node_id
WHERE l.relation='PRODUCT' AND d.source_type='iot_device' AND p.source_type='iot_product';

CREATE FUNCTION iot_write_device_product_link() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE device_node UUID; product_node UUID; device_key BIGINT;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('iot.assembly.graph',0));
    device_key := CASE WHEN TG_OP='DELETE' THEN OLD.device_id ELSE NEW.device_id END;
    SELECT id INTO STRICT device_node FROM iot_node WHERE source_type='iot_device' AND source_id=device_key FOR UPDATE;
    IF TG_OP='DELETE' THEN
        DELETE FROM iot_node_link WHERE from_node_id=device_node AND relation='PRODUCT';
    ELSE
        SELECT id INTO STRICT product_node FROM iot_node WHERE source_type='iot_product' AND source_id=NEW.product_id AND NOT archived;
        INSERT INTO iot_node_link(from_node_id,to_node_id,relation) VALUES(device_node,product_node,'PRODUCT')
        ON CONFLICT(from_node_id,relation) WHERE relation IN ('PRODUCT','MODEL','CONNECTION','INTERACTION')
        DO UPDATE SET to_node_id=EXCLUDED.to_node_id;
    END IF;
    -- Changing the device type invalidates in-flight configuration; activation is explicit.
    INSERT INTO iot_assembly_state(owner_id,revision,enabled) VALUES(device_node,1,false)
    ON CONFLICT(owner_id) DO UPDATE SET revision=iot_assembly_state.revision+1,enabled=false,updated_at=now();
    RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END;
$$;
CREATE TRIGGER trg_iot_device_product_link INSTEAD OF INSERT OR UPDATE OR DELETE ON iot_device_product_link
FOR EACH ROW EXECUTE FUNCTION iot_write_device_product_link();
COMMENT ON COLUMN iot_device.product_id IS 'Import archive only; current product relation is iot_node_link PRODUCT.';
