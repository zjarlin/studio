UPDATE library_definition library
SET spec = JSONB_SET(
        library.spec,
        '{dependency}',
        TO_JSONB('//lib/biz/iot'::TEXT),
        TRUE
    )
FROM lowcode_definition definition
WHERE definition.id = library.id
  AND definition.code = 'iot';

UPDATE lowcode_definition
SET update_time = TIMESTAMP '2026-09-04 10:40:00',
    version = version + 1
WHERE code = 'iot'
  AND definition_type = 'LIBRARY';
