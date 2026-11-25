import { supabase } from './supabase';
import { ORG_PUBLIC_COLUMNS, type Organization, type ProviderService, type ServiceCategory } from './types';

export type ProviderWithServices = Organization & { provider_services: ProviderService[] };

export async function fetchCategories(): Promise<ServiceCategory[]> {
  const { data, error } = await supabase
    .from('service_categories')
    .select('id, slug, name, description, icon, sort_order')
    .order('sort_order');
  if (error) throw error;
  return (data ?? []) as ServiceCategory[];
}

export async function fetchProviders(): Promise<ProviderWithServices[]> {
  const { data, error } = await supabase
    .from('organizations')
    .select(`${ORG_PUBLIC_COLUMNS}, provider_services(id, organization_id, category_id, price_per_hour, description, active)`)
    .eq('status', 'active')
    .order('name');
  if (error) throw error;
  return ((data ?? []) as unknown as ProviderWithServices[]).map((p) => ({
    ...p,
    provider_services: p.provider_services.filter((s) => s.active),
  }));
}

export async function fetchProviderBySlug(slug: string): Promise<ProviderWithServices | null> {
  const { data, error } = await supabase
    .from('organizations')
    .select(`${ORG_PUBLIC_COLUMNS}, provider_services(id, organization_id, category_id, price_per_hour, description, active)`)
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const p = data as unknown as ProviderWithServices;
  return { ...p, provider_services: p.provider_services.filter((s) => s.active) };
}

export function lowestPrice(services: ProviderService[]) {
  if (services.length === 0) return null;
  return Math.min(...services.map((s) => Number(s.price_per_hour)));
}

export type RecipientRef = { id: string; full_name: string; canManage: boolean };

export async function fetchRecipientRefs(userId: string): Promise<RecipientRef[]> {
  const [own, access] = await Promise.all([
    supabase.from('care_recipients').select('id, full_name').eq('created_by', userId).order('created_at'),
    supabase.from('recipient_access').select('permission, care_recipients(id, full_name)').eq('user_id', userId),
  ]);
  if (own.error) throw own.error;
  if (access.error) throw access.error;
  const map = new Map<string, RecipientRef>();
  for (const r of own.data ?? []) map.set(r.id, { id: r.id, full_name: r.full_name, canManage: true });
  for (const a of (access.data ?? []) as unknown as { permission: string; care_recipients: { id: string; full_name: string } | null }[]) {
    if (!a.care_recipients || map.has(a.care_recipients.id)) continue;
    map.set(a.care_recipients.id, { ...a.care_recipients, canManage: a.permission === 'manage' });
  }
  return Array.from(map.values());
}
