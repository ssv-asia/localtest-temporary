import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { fetchAdminMemberDiagnostics, type MemberDiagnostics, fetchAdminMemberUsage, fetchAdminRequestSample, fetchAdminUsageCatalog, type MemberUsage, type RequestSample, type UsageModel } from '@/lib/admin-usage-client';

type Colors = { text: string; textSecondary: string; accent: string; border: string; surfaceRaised: string };
type Scope = object;
type Load<T> = { scope: Scope; value: T | null };
const formatMoney = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

export function AdminMemberUsagePanel({ token, email, colors, onOpenGateway }: {
  token: string; email: string; colors: Colors; onOpenGateway: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [allModels, setAllModels] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scope = useMemo(() => ({}), [token, email, attempt, open]);
  const [usage, setUsage] = useState<Load<MemberUsage> | null>(null);
  const [catalog, setCatalog] = useState<Load<UsageModel[]> | null>(null);
  const [sample, setSample] = useState<Load<RequestSample> | null>(null);
  const [diagnostics, setDiagnostics] = useState<Load<MemberDiagnostics> | null>(null);
  useEffect(() => {
    if (!open || !token || !email) return;
    const controller = new AbortController();
    const load = <T,>(task: Promise<T>, update: (next: Load<T>) => void) => {
      void task.then(value => { if (!controller.signal.aborted) update({ scope, value }); },
        () => { if (!controller.signal.aborted) update({ scope, value: null }); });
    };
    load(fetchAdminMemberUsage(token, email, controller.signal), setUsage);
    load(fetchAdminUsageCatalog(token, controller.signal), setCatalog);
    load(fetchAdminRequestSample(token, email, controller.signal), setSample);
    load(fetchAdminMemberDiagnostics(token, email, controller.signal), setDiagnostics);
    return () => controller.abort();
  }, [scope, open, token, email]);
  const member = usage?.scope === scope ? usage.value : undefined;
  const models = catalog?.scope === scope ? catalog.value : undefined;
  const recent = sample?.scope === scope ? sample.value : undefined;
  const activity = diagnostics?.scope === scope ? diagnostics.value : undefined;
  const busy = activity === undefined || member === undefined || models === undefined || recent === undefined;
  const copy = { color: colors.textSecondary };
  const title = { color: colors.text, fontWeight: '600' as const };
  const availableNames = new Map((models ?? []).map(model => [model.id, model.name]));
  const modelGroups = [
    { modality: 'text', label: 'Text' }, { modality: 'image', label: 'Image' }, { modality: 'video', label: 'Video' },
  ];
  return <View style={[styles.card, { backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
      onPress={() => { setOpen(!open); setAllModels(false); }} style={styles.button}>
      <Text style={title}>{open ? 'Hide usage and billing' : 'Usage and billing'}</Text>
    </Pressable>
    {open ? <>
      <Text style={copy}>{email}</Text>
      {busy ? <ActivityIndicator accessibilityLabel="Loading live Gateway data" color={colors.accent} /> : null}
      {member === null ? <Text style={copy}>Member billing data is unavailable. No balance or eligibility was assumed.</Text> : null}
      {member ? <>
        <Text accessibilityRole="header" style={title}>{member.plan}</Text>
        <Text style={copy}>Usage-based billing: {member.eligible ? 'Eligible' : 'Not eligible'}</Text>
        <Text style={copy}>Admin access override: {member.adminUsageEnabled ? 'On' : 'Off'}</Text>
        <Text style={copy}>Prepaid balance: {formatMoney(member.balancePaise)}</Text>
        <Text accessibilityRole="header" style={title}>Enabled prepaid models · {member.selectedModels.length}</Text>
        {member.selectedModels.length ? member.selectedModels.map(id => (
          <Text key={id} selectable style={copy}>{availableNames.get(id) ?? id}</Text>
        )) : <Text style={copy}>No models selected for prepaid usage.</Text>}
        <Text accessibilityRole="header" style={title}>Recent prepaid transactions</Text>
        {member.history.length ? member.history.map((entry, index) => (
          <Text key={entry.createdAt + ':' + index} style={copy}>
            {entry.kind} · {formatMoney(entry.amountPaise)} · {new Date(entry.createdAt * 1000).toLocaleDateString()}
          </Text>
        )) : <Text style={copy}>No prepaid transactions returned.</Text>}
      </> : null}
      <Text accessibilityRole="header" style={title}>Recent Gateway requests</Text>
      {recent ? <Text style={copy}>{recent.requests ? `${recent.failed} failed of ${recent.requests} returned${recent.tokens === null ? '' : ` · ${recent.tokens.toLocaleString()} tokens`}` : 'No recent requests returned.'}</Text>
        : recent === null ? <Text style={copy}>Request sample unavailable.</Text> : null}
      <Text style={copy}>This sample is not a session list, device activity, or a billing total.</Text>
      <Text accessibilityRole="header" style={title}>Paired agents and sign-ins</Text>
      {activity ? <>
        <Text style={copy}>Active paired agents: {activity.activeAgents}</Text>
        {activity.lastChatRequestAt ? <Text style={copy}>Last chat request: {new Date(activity.lastChatRequestAt * 1000).toLocaleString()}</Text> : null}
        {activity.recordedPeriodTokens === null ? null :
          <Text style={copy}>Recorded tokens this period: {activity.recordedPeriodTokens.toLocaleString()}</Text>}
        <Text style={copy}>The Gateway does not record a login history or list of signed-in phones.</Text>
      </> : activity === null ? <Text style={copy}>Additional activity data is unavailable.</Text> : null}
      {models === null ? <Text style={copy}>Live model catalog unavailable; displayed member selections use their IDs.</Text> : null}
      {models ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: allModels }}
        onPress={() => setAllModels(!allModels)} style={styles.button}>
        <Text style={{ color: colors.accent }}>{allModels ? 'Hide live catalog' : `View live model catalog (${models.length})`}</Text>
      </Pressable> : null}
      {models && allModels ? modelGroups.map(group => {
        const options = models.filter(model => model.modality === group.modality);
        return options.length ? <View key={group.modality} style={styles.group}>
          <Text accessibilityRole="header" style={title}>{group.label} · {options.length}</Text>
          {options.slice(0, 30).map((model, i) => <Text key={model.id + ':' + i} selectable style={copy}>{model.name} · {model.id}</Text>)}
          {options.length > 30 ? <Text style={copy}>First 30 shown. Open Gateway controls for the complete catalog.</Text> : null}
        </View> : null;
      }) : null}
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }}
          style={styles.button} onPress={() => setAttempt(previous => previous + 1)}>
          <Text style={{ color: colors.accent }}>Refresh</Text>
        </Pressable>
        <Pressable accessibilityRole="link" accessibilityLabel="Open browser admin controls for billing and model changes"
          onPress={onOpenGateway} style={styles.button}>
          <Text style={{ color: colors.accent }}>Manage in browser</Text>
        </Pressable>
      </View>
      <Text style={copy}>Changes to access, model selections and grants require separate admin sign-in.</Text>
    </> : null}
  </View>;
}
const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, gap: 8, marginTop: 14, paddingHorizontal: 12, paddingBottom: 10 },
  button: { minHeight: 44, justifyContent: 'center' },
  group: { gap: 6, marginBottom: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
});
