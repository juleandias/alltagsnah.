/*
  State rule sources checked on 2026-12-02. Only configure rules backed by
  current official state sources; leave every other state untouched.

  Baden-Württemberg:
  - State information: https://sozialministerium.baden-wuerttemberg.de/de/gesundheit-pflege/pflege/ehrenamt-und-selbsthilfe/anerkennung-einzelhelfende
  - Amendment to UstA-VO, published 2024-12-11 and effective the following day:
    https://sozialministerium.baden-wuerttemberg.de/fileadmin/redaktion/m-sm/intern/downloads/Downloads_Pflege/241210_AenderungsVO_UstA-VO.pdf

  Niedersachsen:
  - Current state requirements and the 2025-10-15 effective date:
    https://soziales.niedersachsen.de/startseite/soziales_gesundheit/gesundheit_und_pflege/angebote_zur_unterstutzung_im_alltag/angebote-zur-unterstutzung-im-alltag-nach-dem-sgb-xi-entlastungsbetrag-208184.html

  These records are informational only. The application does not collect or
  verify every requirement and does not determine eligibility or reimbursement.
*/

UPDATE public.neighborhood_assistance_rules
SET
  configuration_status = 'configured',
  source_url = 'https://sozialministerium.baden-wuerttemberg.de/de/gesundheit-pflege/pflege/ehrenamt-und-selbsthilfe/anerkennung-einzelhelfende',
  effective_from = DATE '2024-12-12',
  source_checked_at = DATE '2026-12-02',
  rule_payload = $bw$
  {
    "volunteer_declaration_required": true,
    "exclude_relationship_within_second_degree": true,
    "exclude_shared_household": true,
    "exclude_registered_caregiver": true,
    "training_paths": ["information_material_confirmation"],
    "insurer_data_match_consent_required": false,
    "supported_person_count_is_self_declared": true,
    "supported_person_count_limit": 2,
    "supported_person_count_measure": "simultaneously",
    "minimum_helper_age": 16,
    "guardian_consent_required_for_under_18": true,
    "recognition_model": "Anerkennungsfiktion nach Bestätigung der Voraussetzungen",
    "preliminary_check_supported": false,
    "legal_source": "https://sozialministerium.baden-wuerttemberg.de/fileadmin/redaktion/m-sm/intern/downloads/Downloads_Pflege/241210_AenderungsVO_UstA-VO.pdf",
    "requirements_summary": [
      "Die Hilfe wird ehrenamtlich erbracht.",
      "Helfende sind mindestens 16 Jahre alt; bei Minderjährigen ist die Einwilligung der Sorgeberechtigten erforderlich.",
      "Keine Verwandtschaft oder Schwägerschaft bis zum zweiten Grad, kein gemeinsamer Haushalt und keine Tätigkeit als Pflegeperson.",
      "Höchstens zwei pflegebedürftige Personen werden gleichzeitig unterstützt.",
      "Die von den Pflegekassen bereitgestellten Informationen zum Einsatz werden zur Kenntnis genommen und dies wird bestätigt.",
      "Eine Einwilligung zum Datenabgleich ist möglich, aber keine zwingende Anerkennungsvoraussetzung."
    ],
    "platform_check_limitations": [
      "Das Mindestalter und die erforderliche Einwilligung der Sorgeberechtigten werden nicht erfasst.",
      "Die Grenze von zwei gleichzeitig unterstützten Personen wird nicht durch die Plattform geprüft."
    ]
  }
  $bw$::jsonb,
  updated_at = now()
WHERE state_code = 'DE-BW'
  AND configuration_status = 'not_configured';

UPDATE public.neighborhood_assistance_rules
SET
  configuration_status = 'configured',
  source_url = 'https://soziales.niedersachsen.de/startseite/soziales_gesundheit/gesundheit_und_pflege/angebote_zur_unterstutzung_im_alltag/angebote-zur-unterstutzung-im-alltag-nach-dem-sgb-xi-entlastungsbetrag-208184.html',
  effective_from = DATE '2025-10-15',
  source_checked_at = DATE '2026-12-02',
  rule_payload = $ni$
  {
    "volunteer_declaration_required": true,
    "exclude_relationship_within_second_degree": true,
    "exclude_any_relationship_or_affinity": true,
    "exclude_shared_household": true,
    "exclude_registered_caregiver": true,
    "training_paths": ["course"],
    "professional_qualification_accepted": true,
    "supported_person_count_is_self_declared": true,
    "supported_person_count_limit": 2,
    "supported_person_count_measure": "simultaneously",
    "minimum_helper_age": 16,
    "maximum_compensation_percent_of_statutory_minimum_wage": 85,
    "formal_recognition_required": false,
    "preliminary_check_supported": false,
    "requirements_summary": [
      "Helfende sind mindestens 16 Jahre alt.",
      "Helfende sind mit der unterstützten Person nicht verwandt oder verschwägert.",
      "Helfende leben nicht mit der unterstützten Person in einem gemeinsamen Haushalt und sind dort nicht als Pflegeperson tätig.",
      "Höchstens zwei pflegebedürftige Personen werden gleichzeitig unterstützt.",
      "Helfende bestätigen, dass sie Fachkraft sind oder eine Schulung beziehungsweise einen Pflegekurs der Pflegekassen absolviert haben.",
      "Die Aufwandsentschädigung überschreitet 85 Prozent des gesetzlichen Mindestlohns nicht.",
      "Seit dem 15. Oktober 2025 ist für ehrenamtliche Nachbarschaftshilfe keine formelle Anerkennung erforderlich."
    ],
    "platform_check_limitations": [
      "Die Plattform erfasst weder das Mindestalter noch Verwandtschaft außerhalb des zweiten Grades.",
      "Eine berufliche Qualifikation kann hier nicht als eigener Qualifizierungsweg dokumentiert werden.",
      "Die Qualifikation und die Entschädigungsgrenze werden nicht geprüft."
    ]
  }
  $ni$::jsonb,
  updated_at = now()
WHERE state_code = 'DE-NI'
  AND configuration_status = 'not_configured';
