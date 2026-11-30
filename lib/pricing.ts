import type { ProviderService } from './types';

export function lowestPrice(services: ProviderService[]) {
  if (services.length === 0) return null;
  return Math.min(...services.map((service) => Number(service.price_per_hour)));
}
