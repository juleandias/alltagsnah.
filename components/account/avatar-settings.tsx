'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, Loader as Loader2, Trash2, ZoomIn } from 'lucide-react';
import { toast } from 'sonner';
import { UserAvatar } from '@/components/account/user-avatar';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { supabase } from '@/lib/supabase';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const OUTPUT_SIZE = 512;
const PREVIEW_SIZE = 224;

type Crop = { img: HTMLImageElement; zoom: number; cx: number; cy: number };

function sourceRect({ img, zoom, cx, cy }: Crop) {
  const side = Math.min(img.naturalWidth, img.naturalHeight) / zoom;
  const x = Math.min(Math.max(cx - side / 2, 0), img.naturalWidth - side);
  const y = Math.min(Math.max(cy - side / 2, 0), img.naturalHeight - side);
  return { x, y, side };
}

function draw(canvas: HTMLCanvasElement, crop: Crop, size: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.width = size;
  canvas.height = size;
  const { x, y, side } = sourceRect(crop);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(crop.img, x, y, side, side, 0, 0, size, size);
}

function loadImage(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode'));
    };
    img.src = url;
  });
}

export function AvatarSettings() {
  const { session, profile, refresh } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [crop, setCrop] = useState<Crop | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (crop && previewRef.current) draw(previewRef.current, crop, PREVIEW_SIZE * 2);
  }, [crop]);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Bitte wählen Sie ein Foto im Format JPG, PNG oder WebP.');
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      setError('Das Foto ist zu groß. Bitte wählen Sie eines bis 10 MB.');
      return;
    }
    try {
      const img = await loadImage(file);
      if (img.naturalWidth < 64 || img.naturalHeight < 64) {
        setError('Das Foto ist zu klein. Bitte wählen Sie ein größeres.');
        return;
      }
      setCrop({ img, zoom: 1, cx: img.naturalWidth / 2, cy: img.naturalHeight / 2 });
    } catch {
      setError('Dieses Foto konnte nicht geöffnet werden. Bitte versuchen Sie ein anderes.');
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drag.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current || !crop) return;
    const { x, y, side } = sourceRect(crop);
    const scale = side / PREVIEW_SIZE;
    const dx = (e.clientX - drag.current.x) * scale;
    const dy = (e.clientY - drag.current.y) * scale;
    drag.current = { x: e.clientX, y: e.clientY };
    setCrop({ ...crop, cx: x + side / 2 - dx, cy: y + side / 2 - dy });
  };

  const save = async () => {
    if (!crop || !session) return;
    setBusy(true);
    setError('');
    const canvas = document.createElement('canvas');
    draw(canvas, crop, OUTPUT_SIZE);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (!blob) {
      setError('Das Foto konnte nicht vorbereitet werden.');
      setBusy(false);
      return;
    }
    const path = `${session.user.id}/${crypto.randomUUID()}.jpg`;
    const { error: upError } = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (upError) {
      console.error('avatar upload failed', upError);
      setError('Das Foto konnte nicht hochgeladen werden. Bitte versuchen Sie es erneut.');
      setBusy(false);
      return;
    }
    const { data: oldPath, error: regError } = await supabase.rpc('set_my_avatar', { p_path: path });
    if (regError) {
      console.error('avatar register failed', regError);
      await supabase.storage.from('avatars').remove([path]);
      setError('Das Foto konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.');
      setBusy(false);
      return;
    }
    if (typeof oldPath === 'string' && oldPath && oldPath !== path) {
      const { error: rmError } = await supabase.storage.from('avatars').remove([oldPath]);
      if (rmError) console.error('old avatar cleanup failed', rmError);
    }
    await refresh();
    setCrop(null);
    setBusy(false);
    toast.success('Ihr Profilfoto ist gespeichert.');
  };

  const removePhoto = async () => {
    setBusy(true);
    setError('');
    const { data: oldPath, error: err } = await supabase.rpc('set_my_avatar', { p_path: null });
    if (err) {
      console.error('avatar clear failed', err);
      setError('Das Foto konnte nicht entfernt werden. Bitte versuchen Sie es erneut.');
      setBusy(false);
      return;
    }
    if (typeof oldPath === 'string' && oldPath) {
      const { error: rmError } = await supabase.storage.from('avatars').remove([oldPath]);
      if (rmError) console.error('avatar file delete failed', rmError);
    }
    await refresh();
    setBusy(false);
    toast.success('Ihr Profilfoto wurde entfernt.');
  };

  const name = profile?.full_name ?? session?.user.email ?? '';

  return (
    <div className="space-y-4">
      <input ref={fileRef} type="file" accept={ALLOWED_TYPES.join(',')} className="sr-only" onChange={pick} tabIndex={-1} aria-hidden />
      {crop ? (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Verschieben Sie das Foto mit der Maus oder dem Finger und wählen Sie den Ausschnitt.</p>
          <canvas
            ref={previewRef}
            style={{ width: PREVIEW_SIZE, height: PREVIEW_SIZE }}
            className="cursor-grab touch-none rounded-full border-4 border-white shadow-lg ring-1 ring-border active:cursor-grabbing"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
            role="img"
            aria-label="Vorschau des Profilfotos"
          />
          <div className="flex max-w-[280px] items-center gap-3">
            <ZoomIn className="h-4 w-4 text-muted-foreground" />
            <Slider aria-label="Vergrößern" min={1} max={3} step={0.05} value={[crop.zoom]} onValueChange={([zoom]) => setCrop({ ...crop, zoom })} />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button onClick={save} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Foto speichern</Button>
            <Button variant="ghost" onClick={() => setCrop(null)} disabled={busy}>Abbrechen</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-5">
          <UserAvatar path={profile?.avatar_path} name={name} className="h-20 w-20 text-2xl" />
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Camera className="h-4 w-4" /> {profile?.avatar_path ? 'Foto ersetzen' : 'Foto hochladen'}
            </Button>
            {profile?.avatar_path && (
              <Button variant="ghost" onClick={removePhoto} disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Entfernen
              </Button>
            )}
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">JPG, PNG oder WebP. Das Foto sehen nur Personen, mit denen Sie über Alltagsnah verbunden sind.</p>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
    </div>
  );
}
