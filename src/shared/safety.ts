// Safety checklist items: SAFE HANDLING and PRE-SORTING only.
// Never dismantling or component-stripping steps.
// Mirrors public.required_checklist() (tests compare them).
// Content needs review by an occupational-safety expert before field use.

export interface SafetyCategory {
  slug: string;
  has_screen: boolean;
  has_battery: boolean;
  is_battery: boolean;
}

export type ChecklistItem =
  | 'devices_intact'
  | 'no_burning'
  | 'screen_unbroken'
  | 'crt_unbroken'
  | 'battery_checked'
  | 'terminals_taped'
  | 'stored_cool_dry'
  | 'cables_unburnt';

export function requiredChecklist(c: SafetyCategory): ChecklistItem[] {
  const items: ChecklistItem[] = ['devices_intact', 'no_burning'];
  if (c.has_screen && c.slug !== 'crt_tv') items.push('screen_unbroken');
  if (c.slug === 'crt_tv') items.push('crt_unbroken');
  if (c.has_battery) items.push('battery_checked');
  if (c.is_battery) items.push('terminals_taped', 'stored_cool_dry');
  if (c.slug === 'cable') items.push('cables_unburnt');
  return items;
}

export function isChecklistComplete(c: SafetyCategory, answers: Partial<Record<string, boolean>>): boolean {
  return requiredChecklist(c).every((k) => answers[k] === true);
}
