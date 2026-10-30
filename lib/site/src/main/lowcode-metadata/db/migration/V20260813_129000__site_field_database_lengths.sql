WITH field_length(model_code, field_code, max_length) AS (
    VALUES
        ('siteBanner', 'title', 128), ('siteBanner', 'subtitle', 255), ('siteBanner', 'linkUrl', 512),
        ('sitePartner', 'name', 128), ('sitePartner', 'linkUrl', 512),
        ('companyProfile', 'title', 128), ('companyProfile', 'summary', 512),
        ('companyProfile', 'foundedYear', 32), ('companyProfile', 'customerCount', 32),
        ('companyProfile', 'teamSize', 32),
        ('companyHistory', 'yearLabel', 32), ('companyHistory', 'title', 128),
        ('companyHistory', 'description', 512),
        ('companyCertificate', 'name', 128), ('companyCertificate', 'description', 512),
        ('siteNews', 'title', 180), ('siteNews', 'category', 64), ('siteNews', 'summary', 512),
        ('siteNews', 'author', 64), ('siteNews', 'status', 16),
        ('siteJob', 'title', 128), ('siteJob', 'department', 128), ('siteJob', 'location', 128),
        ('siteJob', 'education', 64), ('siteJob', 'employmentType', 64), ('siteJob', 'summary', 512),
        ('siteJob', 'responsibilities', 255), ('siteJob', 'requirements', 255), ('siteJob', 'preferred', 255),
        ('contactLead', 'name', 64), ('contactLead', 'company', 128), ('contactLead', 'phone', 32),
        ('contactLead', 'email', 128), ('contactLead', 'source', 64), ('contactLead', 'ip', 64),
        ('contactLead', 'userAgent', 512), ('contactLead', 'status', 16), ('contactLead', 'remark', 512),
        ('demoBooking', 'name', 64), ('demoBooking', 'company', 128), ('demoBooking', 'phone', 32),
        ('demoBooking', 'email', 128), ('demoBooking', 'preferredWindow', 32), ('demoBooking', 'topic', 128),
        ('demoBooking', 'source', 64), ('demoBooking', 'ip', 64), ('demoBooking', 'userAgent', 512),
        ('demoBooking', 'status', 16), ('demoBooking', 'remark', 512),
        ('siteConfig', 'siteName', 128), ('siteConfig', 'phone', 64), ('siteConfig', 'email', 128),
        ('siteConfig', 'address', 255), ('siteConfig', 'icpNo', 128), ('siteConfig', 'publicSecurityNo', 128),
        ('siteConfig', 'copyrightText', 255)
)
UPDATE lowcode_field field
SET max_length = field_length.max_length,
    update_time = TIMESTAMP '2026-08-13 16:50:00'
FROM lowcode_model model, field_length
WHERE field.model_id = model.id
  AND model.model_code = field_length.model_code
  AND field.field_code = field_length.field_code;

UPDATE lowcode_model model
SET entity_config = jsonb_set(
        model.entity_config,
        '{inheritedProperties}',
        (
            SELECT jsonb_agg(
                CASE property ->> 'name'
                    WHEN 'name' THEN property || '{"maxLength":128}'::jsonb
                    WHEN 'category' THEN property || '{"maxLength":64}'::jsonb
                    WHEN 'summary' THEN property || '{"maxLength":512}'::jsonb
                    ELSE property
                END
                ORDER BY ordinal
            )
            FROM jsonb_array_elements(model.entity_config -> 'inheritedProperties')
                WITH ORDINALITY AS inherited(property, ordinal)
        )
    ),
    update_time = TIMESTAMP '2026-08-13 16:50:00'
WHERE model.model_code IN ('siteProduct', 'siteSolution');
