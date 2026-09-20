ALTER TABLE iot_simulation_session ADD COLUMN process_id UUID;
ALTER TABLE iot_simulation_session ADD COLUMN heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now();
UPDATE iot_simulation_session SET state='EXPIRED',stopped_at=now() WHERE state='RUNNING';
CREATE INDEX idx_iot_simulation_running_lease ON iot_simulation_session(heartbeat_at) WHERE state='RUNNING';
