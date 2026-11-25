-- Add technical support as a new service category.
-- Existing categories remain unchanged.

INSERT INTO public.service_categories (
    slug,
    name,
    description,
    icon,
    sort_order
)
VALUES (
    'technische-unterstuetzung',
    'Technische Unterstützung',
    'Unterstützung bei technischen Aufgaben, Geräten, Einrichtung und kleineren technischen Problemen.',
    'wrench',
    7
)
ON CONFLICT (slug) DO NOTHING;
