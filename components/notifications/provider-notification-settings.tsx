'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, ClipboardList, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { useOrg } from '@/components/provider/org-context';
import { NotificationPreferences } from '@/components/notifications/notification-preferences';
import {
  deleteHelperQualification,
  loadHelperQualifications,
  loadNotificationChannels,
  loadNotificationHelpers,
  loadProviderNotificationRules,
  saveHelperQualification,
  saveProviderNotificationRules,
} from '@/lib/notification-api';
import { formatDate } from '@/lib/format';
import {
  NOTIFICATION_CATEGORIES,
  type HelperQualification,
  type NotificationChannel,
  type NotificationHelper,
  type ProviderNotificationRule,
} from '@/lib/notifications';

export function ProviderNotificationSettings() {
  const { orgId } = useOrg();
  const [rules, setRules] = useState<ProviderNotificationRule[] | null>(null);
  const [channels, setChannels] = useState<NotificationChannel[] | null>(null);
  const [helpers, setHelpers] = useState<NotificationHelper[] | null>(null);
  const [qualifications, setQualifications] = useState<HelperQualification[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [savingQualification, setSavingQualification] = useState(false);
  const [qualificationId, setQualificationId] = useState<string | null>(null);
  const [helperId, setHelperId] = useState('');
  const [qualificationName, setQualificationName] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [expiryBounds, setExpiryBounds] = useState<{ min: string; max: string } | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    setRules(null);
    setChannels(null);
    setHelpers(null);
    setQualifications(null);
    try {
      const [loadedRules, loadedChannels, loadedHelpers, loadedQualifications] = await Promise.all([
        loadProviderNotificationRules(orgId),
        loadNotificationChannels(),
        loadNotificationHelpers(orgId),
        loadHelperQualifications(orgId),
      ]);
      const ruleMap = new Map(loadedRules.map((rule) => [rule.category, rule]));
      setRules(NOTIFICATION_CATEGORIES.map(({ key }) => ruleMap.get(key) ?? {
        category: key,
        in_app_enabled: true,
        email_enabled: false,
      }));
      setChannels(loadedChannels);
      setHelpers(loadedHelpers);
      setQualifications(loadedQualifications);
      setHelperId((current) => current || loadedHelpers[0]?.user_id || '');
    } catch {
      setFailed(true);
    }
  }, [orgId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const now = new Date();
      setExpiryBounds({
        min: new Date(now.getTime() - 365 * 86400000).toISOString().slice(0, 10),
        max: new Date(now.getTime() + 3650 * 86400000).toISOString().slice(0, 10),
      });
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const emailActive = channels?.some((channel) => channel.channel === 'email' && channel.active) ?? false;
  const whatsapp = channels?.find((channel) => channel.channel === 'whatsapp_business');
  const telegram = channels?.find((channel) => channel.channel === 'telegram');
  const helperName = useMemo(
    () => new Map((helpers ?? []).map((helper) => [helper.user_id, helper.profiles?.full_name || 'Name nicht hinterlegt'])),
    [helpers],
  );

  const updateRule = (category: ProviderNotificationRule['category'], key: 'in_app_enabled' | 'email_enabled', checked: boolean) => {
    setRules((current) => current?.map((rule) => rule.category === category ? { ...rule, [key]: checked } : rule) ?? null);
  };

  const saveRules = async () => {
    if (!rules) return;
    setSavingRules(true);
    try {
      const next = rules.map((rule) => ({ ...rule, email_enabled: emailActive && rule.email_enabled }));
      await saveProviderNotificationRules(orgId, next);
      setRules(next);
      toast.success('Teamregeln gespeichert.');
    } catch {
      toast.error('Teamregeln konnten nicht gespeichert werden.');
    } finally {
      setSavingRules(false);
    }
  };

  const resetQualification = () => {
    setQualificationId(null);
    setQualificationName('');
    setExpiresOn('');
    setHelperId(helpers?.[0]?.user_id ?? '');
  };

  const saveQualification = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!helperId || !qualificationName.trim() || !expiresOn) return;
    setSavingQualification(true);
    try {
      await saveHelperQualification({
        id: qualificationId ?? undefined,
        organizationId: orgId,
        helperId,
        qualificationName: qualificationName.trim(),
        expiresOn,
      });
      const refreshed = await loadHelperQualifications(orgId);
      setQualifications(refreshed);
      resetQualification();
      toast.success(qualificationId ? 'Qualifikation aktualisiert.' : 'Qualifikation eingetragen.');
    } catch {
      toast.error('Qualifikation konnte nicht gespeichert werden.');
    } finally {
      setSavingQualification(false);
    }
  };

  const editQualification = (item: HelperQualification) => {
    setQualificationId(item.id);
    setHelperId(item.helper_id);
    setQualificationName(item.qualification_name);
    setExpiresOn(item.expires_on);
  };

  const removeQualification = async (item: HelperQualification) => {
    if (!window.confirm(`Eintrag „${item.qualification_name}“ wirklich löschen?`)) return;
    try {
      await deleteHelperQualification(item.id, orgId);
      setQualifications((current) => current?.filter((qualification) => qualification.id !== item.id) ?? null);
      if (qualificationId === item.id) resetQualification();
      toast.success('Eintrag gelöscht.');
    } catch {
      toast.error('Eintrag konnte nicht gelöscht werden.');
    }
  };

  return (
    <div className="space-y-8">
      <NotificationPreferences area="provider" />

      <section className="rounded-3xl border bg-white p-5 sm:p-7" data-testid="provider-notification-rules">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-secondary text-primary">
            <CalendarClock className="h-6 w-6" />
          </span>
          <div>
            <p className="text-sm font-bold uppercase tracking-wider text-primary">Team-Kommunikation</p>
            <h2 className="mt-2 font-display text-2xl">Benachrichtigungsregeln</h2>
            <p className="mt-1 text-muted-foreground">Wählen Sie, welche Hinweise Ihr Anbieterteam erhält.</p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2 text-sm" data-testid="provider-notification-channel-status">
          <span className={`rounded-full px-3 py-1.5 font-bold ${emailActive ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
            E-Mail: {emailActive ? 'eingerichtet' : 'nicht eingerichtet'}
          </span>
          <span className={`rounded-full px-3 py-1.5 ${whatsapp?.active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
            WhatsApp Business: {whatsapp?.has_error ? 'Fehler' : whatsapp?.active ? 'eingerichtet' : 'nicht konfiguriert'}
          </span>
          <span className={`rounded-full px-3 py-1.5 ${telegram?.active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
            Telegram: {telegram?.has_error ? 'Fehler' : telegram?.active ? 'eingerichtet' : 'nicht konfiguriert'}
          </span>
        </div>

        {failed ? (
          <div className="mt-5"><ErrorNotice text="Teamregeln oder Qualifikationsregister konnten nicht geladen werden." onRetry={() => void load()} /></div>
        ) : rules === null || channels === null ? (
          <div className="mt-5"><LoadingBlock rows={3} /></div>
        ) : (
          <>
            <div className="mt-5 overflow-hidden rounded-2xl border">
              <div className="hidden grid-cols-[minmax(0,1fr)_8rem_8rem] gap-4 bg-muted px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted-foreground sm:grid">
                <span>Ereignis</span><span>In-App</span><span>E-Mail</span>
              </div>
              {NOTIFICATION_CATEGORIES.map((category) => {
                const rule = rules.find((item) => item.category === category.key)!;
                return (
                  <div key={category.key} className="grid gap-3 border-t p-4 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_8rem_8rem] sm:items-center sm:gap-4">
                    <div>
                      <p className="font-bold">{category.label}</p>
                      <p className="text-sm text-muted-foreground">{category.description}</p>
                    </div>
                    <label className="flex items-center justify-between gap-2 text-sm font-semibold">
                      <span>In-App</span>
                      <Switch
                        checked={rule.in_app_enabled}
                        onCheckedChange={(checked) => updateRule(category.key, 'in_app_enabled', checked)}
                        aria-label={`${category.label}: In-App`}
                        data-testid={`switch-provider-in-app-${category.key}`}
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 text-sm font-semibold">
                      <span>{emailActive ? 'E-Mail' : 'Nicht aktiv'}</span>
                      <Switch
                        checked={rule.email_enabled}
                        disabled={!emailActive}
                        onCheckedChange={(checked) => updateRule(category.key, 'email_enabled', checked)}
                        aria-label={`${category.label}: E-Mail`}
                        data-testid={`switch-provider-email-${category.key}`}
                      />
                    </label>
                  </div>
                );
              })}
            </div>
            <Button className="mt-4" onClick={() => void saveRules()} disabled={savingRules} data-testid="button-save-provider-rules">
              {savingRules ? 'Wird gespeichert …' : 'Teamregeln speichern'}
            </Button>
          </>
        )}
      </section>

      <section className="rounded-3xl border bg-white p-5 sm:p-7" data-testid="qualification-register">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent text-primary">
            <ClipboardList className="h-6 w-6" />
          </span>
          <div>
            <p className="text-sm font-bold uppercase tracking-wider text-primary">Team-Verwaltung</p>
            <h2 className="mt-2 font-display text-2xl">Qualifikationsregister</h2>
            <p className="mt-1 text-muted-foreground">Erfassen Sie eine Bezeichnung und das Ablaufdatum für ein Teammitglied.</p>
          </div>
        </div>

        <p className="mt-5 rounded-2xl border border-accent bg-accent/30 p-4 text-sm" data-testid="qualification-record-notice">
          Diese Angaben sind eine interne Dokumentation. Alltagsnah prüft oder bestätigt damit keine Qualifikation.
        </p>

        {helpers === null || qualifications === null ? (
          <div className="mt-5"><LoadingBlock rows={2} /></div>
        ) : helpers.length === 0 ? (
          <div className="mt-5">
            <EmptyState icon={Users} title="Noch kein Helferteam" text="Fügen Sie erst ein Teammitglied hinzu, bevor Sie Qualifikationen eintragen." />
          </div>
        ) : (
          <>
            <form onSubmit={(event) => void saveQualification(event)} className="mt-5 grid gap-4 rounded-2xl border bg-background/70 p-4 sm:grid-cols-2" data-testid="form-helper-qualification">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="qualification-helper">Helferin oder Helfer</Label>
                <select
                  id="qualification-helper"
                  value={helperId}
                  onChange={(event) => setHelperId(event.target.value)}
                  className="h-12 w-full rounded-xl border bg-white px-3"
                  required
                  data-testid="select-qualification-helper"
                >
                  {helpers.map((helper) => (
                    <option key={helper.user_id} value={helper.user_id}>
                      {helper.profiles?.full_name || 'Name nicht hinterlegt'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="qualification-name">Qualifikationsbezeichnung</Label>
                <Input
                  id="qualification-name"
                  value={qualificationName}
                  onChange={(event) => setQualificationName(event.target.value)}
                  maxLength={120}
                  required
                  placeholder="z. B. Erste-Hilfe-Kurs"
                  data-testid="input-qualification-name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="qualification-expiry">Ablaufdatum</Label>
                <Input
                  id="qualification-expiry"
                  type="date"
                  value={expiresOn}
                  onChange={(event) => setExpiresOn(event.target.value)}
                  min={expiryBounds?.min}
                  max={expiryBounds?.max}
                  required
                  data-testid="input-qualification-expiry"
                />
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <Button type="submit" disabled={savingQualification} data-testid="button-save-qualification">
                  {savingQualification ? 'Wird gespeichert …' : qualificationId ? 'Änderung speichern' : 'Eintrag hinzufügen'}
                </Button>
                {qualificationId && (
                  <Button type="button" variant="outline" onClick={resetQualification}>Bearbeiten abbrechen</Button>
                )}
              </div>
            </form>

            <div className="mt-6">
              <h3 className="font-bold">Eingetragene Qualifikationen</h3>
              {qualifications.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground">
                  Noch keine Qualifikationen eingetragen.
                </p>
              ) : (
                <ul className="mt-3 divide-y rounded-2xl border" data-testid="qualification-list">
                  {qualifications.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-4" data-testid={`qualification-row-${item.id}`}>
                      <div>
                        <p className="font-bold">{item.qualification_name}</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {helperName.get(item.helper_id) ?? 'Name nicht hinterlegt'} · Ablaufdatum {formatDate(item.expires_on, 'd. MMM yyyy')}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => editQualification(item)}>Bearbeiten</Button>
                        <Button type="button" variant="ghost" size="icon" aria-label="Eintrag löschen" onClick={() => void removeQualification(item)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
