DO $$
BEGIN
  IF to_regclass('public.role_menu_mapping') IS NULL THEN
    IF to_regclass('public.system_role_menu') IS NOT NULL THEN
      ALTER TABLE public.system_role_menu RENAME TO role_menu_mapping;
    ELSIF to_regclass('public.role_system_menu') IS NOT NULL THEN
      ALTER TABLE public.role_system_menu RENAME TO role_menu_mapping;
    ELSE
      CREATE TABLE public.role_menu_mapping (
        role_id BIGINT NOT NULL,
        menu_id BIGINT NOT NULL,
        PRIMARY KEY (role_id, menu_id)
      );
    END IF;
  END IF;
END $$;

ALTER TABLE public.role_menu_mapping ADD COLUMN IF NOT EXISTS role_id BIGINT;
ALTER TABLE public.role_menu_mapping ADD COLUMN IF NOT EXISTS menu_id BIGINT;

DO $$
BEGIN
  IF to_regclass('public.system_role_menu') IS NOT NULL THEN
    INSERT INTO public.role_menu_mapping(role_id, menu_id)
    SELECT DISTINCT role_id, menu_id
    FROM public.system_role_menu old_mapping
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.role_menu_mapping new_mapping
      WHERE new_mapping.role_id = old_mapping.role_id
        AND new_mapping.menu_id = old_mapping.menu_id
    );
  END IF;

  IF to_regclass('public.role_system_menu') IS NOT NULL THEN
    INSERT INTO public.role_menu_mapping(role_id, menu_id)
    SELECT DISTINCT role_id, menu_id
    FROM public.role_system_menu old_mapping
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.role_menu_mapping new_mapping
      WHERE new_mapping.role_id = old_mapping.role_id
        AND new_mapping.menu_id = old_mapping.menu_id
    );
  END IF;

  IF to_regclass('public.system_menu_system_role') IS NOT NULL THEN
    INSERT INTO public.role_menu_mapping(role_id, menu_id)
    SELECT DISTINCT system_role_id, system_menu_id
    FROM public.system_menu_system_role old_mapping
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.role_menu_mapping new_mapping
      WHERE new_mapping.role_id = old_mapping.system_role_id
        AND new_mapping.menu_id = old_mapping.system_menu_id
    );
  END IF;
END $$;

DELETE FROM public.role_menu_mapping target
USING public.role_menu_mapping duplicate
WHERE target.ctid < duplicate.ctid
  AND target.role_id = duplicate.role_id
  AND target.menu_id = duplicate.menu_id;

ALTER TABLE public.role_menu_mapping ALTER COLUMN role_id SET NOT NULL;
ALTER TABLE public.role_menu_mapping ALTER COLUMN menu_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.role_menu_mapping'::regclass
      AND contype = 'p'
  ) THEN
    ALTER TABLE public.role_menu_mapping ADD PRIMARY KEY (role_id, menu_id);
  END IF;
END $$;
