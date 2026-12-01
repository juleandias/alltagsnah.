/*
  Accounts can be created in Supabase Auth before the application schema is
  installed. The signup triggers below only run for future auth.users rows, so
  restore the profile and onboarding draft for those earlier accounts.
  Existing profiles and drafts are never overwritten.
*/

WITH inserted_profiles AS (
  INSERT INTO public.profiles (id, full_name, account_type)
  SELECT
    u.id,
    left(coalesce(u.raw_user_meta_data ->> 'full_name', ''), 120),
    CASE
      WHEN u.raw_user_meta_data ->> 'account_type' IN ('family', 'provider', 'helper', 'senior')
        THEN u.raw_user_meta_data ->> 'account_type'
      ELSE 'family'
    END
  FROM auth.users u
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = u.id
  )
  ON CONFLICT (id) DO NOTHING
  RETURNING id
)
INSERT INTO public.onboarding_drafts (user_id)
SELECT id
FROM inserted_profiles
ON CONFLICT (user_id) DO NOTHING;
