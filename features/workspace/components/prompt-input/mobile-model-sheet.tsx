import { memo, useRef, useState, useEffect } from 'react';
import { ActivityIndicator, Animated, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Check, X } from 'lucide-react-native';

import { Fonts } from '@/constants/theme';
import { matchesModelSearch } from './model-search';
import { usePromptTheme } from './use-theme-colors';
import { ProviderIcon } from './provider-icons';
import type { AgentConfigHandle } from '@expertai/client';
import { useAuthStore } from '@/features/auth/store';
import { saveAgentModelPreference } from '@/features/agent/model-preference';

interface MobileModelSheetProps {
  visible: boolean;
  sessionId?: string | null;
  onClose: () => void;
  config: AgentConfigHandle;
}

function MobileModelSheetComponent({
  visible,
  sessionId,
  onClose,
  config,
}: MobileModelSheetProps) {
  const theme = usePromptTheme();
  const searchRef = useRef<TextInput>(null);
  const [search, setSearch] = useState('');
  const isGateway = config.source === 'gateway';
  // The iOS Cloud composer mounts this sheet on open. Show its first frame
  // immediately, while the normal account-scoped catalog refresh runs.
  const instantPresentation = Platform.OS === 'ios' && isGateway;
  const slideAnim = useRef(new Animated.Value(instantPresentation ? 0 : 300)).current;
  const overlayAnim = useRef(new Animated.Value(instantPresentation ? 1 : 0)).current;

  const models = config.models;
  const reloadModels = config.reload;
  useEffect(() => { if (visible && isGateway) void reloadModels(); }, [visible, isGateway, reloadModels]);
  const currentModel = config.state?.model;

  useEffect(() => {
    if (visible && !instantPresentation) {
      Animated.parallel([
        Animated.timing(overlayAnim, { toValue: 1, duration: 250, useNativeDriver: true }),
        Animated.spring(slideAnim, { toValue: 0, tension: 120, friction: 14, useNativeDriver: true }),
      ]).start();
    }
  }, [instantPresentation, overlayAnim, slideAnim, visible]);

  const animateClose = (cb: () => void) => {
    Animated.parallel([
      Animated.timing(overlayAnim, { toValue: 0, duration: 200, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 300, duration: 200, useNativeDriver: true }),
    ]).start(() => cb());
  };

  const handleClose = () => {
    animateClose(() => {
      setSearch('');
      onClose();
    });
  };

  const [selectingModel, setSelectingModel] = useState<string | null>(null);
  const handleSelect = async (provider: string, modelId: string) => {
    const selectionKey = `${provider}:${modelId}`;
    if (selectingModel) return;
    setSelectingModel(selectionKey);
    try {
      await config.setModel({ provider, modelId });
      const serverId = isGateway ? null : useAuthStore.getState().activeServerId;
      if (serverId) {
        await saveAgentModelPreference(serverId, { provider, modelId }).catch((error) => {
          console.warn('[AGT-302] Could not save the preferred model for new chats:', error);
        });
      }
      animateClose(() => {
        setSearch('');
        onClose();
      });
    } catch {
      // Keep the sheet open and show the server error so the user can retry.
    } finally {
      setSelectingModel(null);
    }
  };

  const providers = (() => {
    if (!models) return [];
    const grouped = new Map<string, { id: string; name: string; provider: string; reasoning?: boolean; description?: string }[]>();
    const order: string[] = [];
    for (const m of models) {
      const provider = m.provider ?? "unknown";
      const name = m.name ?? m.id;
      const searchable = { ...m, name, provider };
      if (!matchesModelSearch(search, searchable)) continue;
      if (!grouped.has(provider)) {
        grouped.set(provider, []);
        order.push(provider);
      }
      grouped.get(provider)!.push({ ...m, name, provider });
    }
    return order.map((p) => ({ name: p, models: grouped.get(p)! }));
  })();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={handleClose}
    >
      <View style={styles.modalRoot}>
        <Animated.View style={[styles.overlay, { opacity: overlayAnim }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} />
        </Animated.View>
        <Animated.View
          style={[
            styles.container,
            { backgroundColor: theme.isDark ? '#1e1e1e' : '#FFFFFF', transform: [{ translateY: slideAnim }] },
          ]}
        >
          <View style={styles.handle}>
            <View style={[styles.handleBar, { backgroundColor: theme.isDark ? '#555' : '#CCC' }]} />
          </View>
          <Text style={[styles.title, { color: theme.textPrimary }]}>Select Model</Text>
          <View style={[styles.searchRow, { backgroundColor: theme.cardBg, borderColor: theme.cardBorder }]}>
            <TextInput
              ref={searchRef}
              style={[styles.searchInput, { color: theme.textPrimary }]}
              value={search}
              onChangeText={setSearch}
              placeholder="Search models..."
              placeholderTextColor={theme.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {search.length > 0 && (
              <Pressable onPress={() => setSearch('')}>
                <X size={16} color={theme.textMuted} strokeWidth={2} />
              </Pressable>
            )}
          </View>
          {config.isLoading && !models && <View style={styles.modelLoading}><ActivityIndicator color={theme.accentColor} /><Text style={[styles.statusText, { color: theme.textMuted }]}>Loading available models…</Text></View>}
          {config.error && !models && <Pressable onPress={config.retry} style={styles.modelLoading}><Text style={[styles.statusText, { color: theme.accentColor }]}>Model list unavailable · Tap to retry</Text></Pressable>}
          {config.isLoading && models && isGateway && <Text accessibilityLiveRegion="polite" style={[styles.statusText, { color: theme.textMuted }]}>Checking models for your account…</Text>}
          {config.error && models && <Pressable accessibilityRole="button" onPress={config.retry}><Text accessibilityLiveRegion="polite" style={[styles.statusText, { color: theme.textMuted }]}>{config.error}</Text></Pressable>}
          {models?.length === 0 && !config.isLoading && <Text style={[styles.statusText, { color: theme.textMuted }]}>No models are available for this computer.</Text>}
          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {providers.map((provider) => (
              <View key={provider.name}>
                <Text style={[styles.providerHeader, { color: theme.sectionColor }]}>
                  {provider.name}
                </Text>
                {provider.models.map((model) => {
                  const isActive = model.id === currentModel?.id && (model.provider ?? 'unknown') === (currentModel?.provider ?? 'unknown');
                  const isSelecting = selectingModel === `${model.provider}:${model.id}`;
                  return (
                    <Pressable
                      key={model.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isActive, disabled: !!selectingModel }}
                      onPress={() => handleSelect(model.provider, model.id)}
                      disabled={!!selectingModel}
                      style={({ pressed }) => [
                        styles.item,
                        pressed && { backgroundColor: theme.hoverBg },
                      ]}
                    >
                      <View style={styles.modelRow}>
                        {isSelecting ? <ActivityIndicator size="small" color={theme.accentColor} /> : <ProviderIcon provider={model.provider} size={14} color={isActive ? theme.accentColor : theme.textMuted} />}
                        <View style={styles.modelLabels}>
                          <Text style={[styles.modelName, { color: isActive ? theme.accentColor : theme.textPrimary }]}>{model.name}</Text>
                          {isGateway && !!model.description && <Text style={[styles.modelDescription, { color: theme.textMuted }]}>{model.description}</Text>}
                        </View>
                      </View>
                      {isActive && <Check size={16} color={theme.accentColor} strokeWidth={2} />}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

export const MobileModelSheet = memo(MobileModelSheetComponent);

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  container: {
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    paddingBottom: 34,
    maxHeight: '70%',
  },
  handle: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  handleBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  title: {
    fontSize: 15,
    fontFamily: Fonts.sansSemiBold,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 20,
    marginBottom: 12,
    height: 40,
    borderRadius: 8,
    borderWidth: 0.633,
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: Fonts.sans,
    outlineStyle: 'none',
  } as any,
  scroll: {
    maxHeight: 400,
  },
  providerHeader: {
    fontSize: 11,
    fontFamily: Fonts.sansMedium,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 4,
  },
  modelLoading: { minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  statusText: { fontSize: 13, fontFamily: Fonts.sans, textAlign: 'center', paddingHorizontal: 20, paddingVertical: 12 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  modelLabels: { flex: 1, gap: 4 },
  modelDescription: { fontSize: 12, fontFamily: Fonts.sans },
  modelRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modelName: {
    fontSize: 13,
    fontFamily: Fonts.sans,
  },
});

