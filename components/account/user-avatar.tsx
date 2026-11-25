'use client';

import { useEffect, useState } from 'react';
import { initials } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

export function useAvatarUrl(path: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (!path) {
      setUrl(null);
      return;
    }
    supabase.storage
      .from('avatars')
      .createSignedUrl(path, 3600)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) console.error('avatar url failed', error);
        setUrl(data?.signedUrl ?? null);
      });
    return () => {
      active = false;
    };
  }, [path]);
  return url;
}

export function UserAvatar({ path, name, className }: { path: string | null | undefined; name: string; className?: string }) {
  const url = useAvatarUrl(path);
  return (
    <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary font-bold text-primary', className)}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        initials(name)
      )}
    </span>
  );
}
