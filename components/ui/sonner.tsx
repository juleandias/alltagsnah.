'use client';

import { useEffect } from 'react';
import { CircleCheck, CircleHelp, CircleX, LoaderCircle, TriangleAlert, X } from 'lucide-react';
import { useTheme } from 'next-themes';
import { toast, Toaster as Sonner, type ExternalToast } from 'sonner';

type ToasterProps = React.ComponentProps<typeof Sonner>;

let dedupeConfigured = false;
const recentToastIds = new Map<string, number>();

function configureToastDeduplication() {
  if (dedupeConfigured) return;
  dedupeConfigured = true;
  const methods = ['success', 'info', 'warning', 'error', 'message', 'loading'] as const;
  type NoticeFn = (message: React.ReactNode, options?: ExternalToast) => string | number;
  const mutableToast = toast as unknown as Record<string, NoticeFn>;
  for (const type of methods) {
    const original = mutableToast[type].bind(toast);
    mutableToast[type] = (message: React.ReactNode, options?: ExternalToast) => {
      if (typeof message !== 'string') return original(message, options);
      const signature = `${type}:${message}`;
      let hash = 2166136261;
      for (let i = 0; i < signature.length; i += 1) hash = Math.imul(hash ^ signature.charCodeAt(i), 16777619);
      const id = options?.id ?? `notice-${(hash >>> 0).toString(36)}`;
      const now = Date.now();
      const key = String(id);
      const last = recentToastIds.get(key);
      recentToastIds.set(key, now);
      if (last && now - last < 1800) return id;
      if (recentToastIds.size > 100) {
        for (const [key, time] of recentToastIds) if (now - time > 10_000) recentToastIds.delete(key);
      }
      return original(message, { ...options, id });
    };
  }
}

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = 'system' } = useTheme();
  useEffect(configureToastDeduplication, []);

  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      className="toaster group"
      position="top-right"
      mobileOffset={{ top: 12, right: 12, left: 12 }}
      closeButton
      duration={5000}
      visibleToasts={4}
      richColors
      icons={{
        success: <CircleCheck className="h-5 w-5" />,
        info: <CircleHelp className="h-5 w-5" />,
        warning: <TriangleAlert className="h-5 w-5" />,
        error: <CircleX className="h-5 w-5" />,
        loading: <LoaderCircle className="h-5 w-5 animate-spin" />,
        close: <X className="h-4 w-4" />,
      }}
      toastOptions={{
        closeButton: true,
        closeButtonAriaLabel: 'Mitteilung schließen',
        classNames: {
          toast:
            'group toast group-[.toaster]:bg-card group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lift',
          success: 'group-[.toast]:border-success/40',
          info: 'group-[.toast]:border-info/40',
          warning: 'group-[.toast]:border-warning/50',
          error: 'group-[.toast]:border-destructive/40',
          description: 'group-[.toast]:text-muted-foreground',
          actionButton:
            'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
          cancelButton:
            'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
