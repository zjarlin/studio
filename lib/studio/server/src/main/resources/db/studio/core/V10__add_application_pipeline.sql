ALTER TABLE ${studioSchema}.studio_application
    ADD COLUMN pipeline JSONB NOT NULL DEFAULT '{"backend": {"url": null, "branch": "main", "contextPath": "."}, "frontend": null}'::JSONB;
