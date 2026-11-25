import {
  Coffee,
  Flower,
  Footprints,
  HeartHandshake,
  ShoppingBasket,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  sparkles: Sparkles,
  'shopping-basket': ShoppingBasket,
  footprints: Footprints,
  coffee: Coffee,
  'heart-handshake': HeartHandshake,
  flower: Flower,
};

export function ServiceIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? HeartHandshake;
  return <Icon className={className} />;
}
