import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  AgentApiError,
  fetchModels,
  sendChatCompletion,
  type ChatMessage,
} from '../agent/agentClient';
import {
  allProviders,
  deleteApiKey,
  findProvider,
  getApiKey,
  loadAgentSettings,
  saveAgentSettings,
  setApiKey,
  type AgentSettings,
} from '../agent/agentStore';
import {
  AGENT_SYSTEM_PROMPT,
  AGENT_TOOLS,
  attemptToolCall,
  confirmPendingWrite,
  formatPendingWriteSummary,
  type PendingWrite,
} from '../agent/agentTools';
import { normalizeBaseUrl, type ProviderConfig } from '../agent/providers';
import { getAppRepository } from '../data/sqliteRepository';
import { getTrip, newId } from '../services/tripService';
import { COLORS } from '../theme';

// Agent avatar / empty-state logo (A3 spark mark).
const AGENT_LOGO = require('../../assets/agent-logo.png') as number;

/**
 * Agent tab (Step 6, UI restyled in 0.5.1) — a ကိုခန့်-style model hub + chat.
 *
 * The owner configures any OpenAI-compatible provider (presets DeepSeek /
 * Gemini / Groq / OpenRouter, or a custom endpoint) with its own API key.
 * Keys live only in expo-secure-store. The agent answers read questions
 * directly through the service layer; every WRITE it proposes appears as a
 * Burmese confirmation card first and is saved only when the owner taps
 * သိမ်းမယ် (see agentTools.ts — confirmPendingWrite is the only write
 * path). This tab is the only part of the app that needs internet.
 *
 * Layout (ChatGPT style): a header pill opens provider/model selection, the
 * ⚙️ button opens the API-key/provider setup — both present the same
 * settings panel as a modal. The composer sits in a KeyboardAvoidingView so
 * it rises with the keyboard, and the message list auto-scrolls to the
 * latest message.
 */

interface DisplayMessage {
  id: number;
  role: 'user' | 'assistant' | 'notice';
  text: string;
}

interface PendingConfirmation {
  pending: PendingWrite;
  summary: string;
}

const MAX_TOOL_ROUNDS = 5;

let displayId = 0;
function nextDisplayId(): number {
  displayId += 1;
  return displayId;
}

export default function AgentScreen() {
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [manualModel, setManualModel] = useState('');
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [settingsBusy, setSettingsBusy] = useState(false);

  const [display, setDisplay] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] =
    useState<PendingConfirmation | null>(null);

  const historyRef = useRef<ChatMessage[]>([
    { role: 'system', content: AGENT_SYSTEM_PROMPT },
  ]);
  const decisionRef = useRef<((confirmed: boolean) => void) | null>(null);
  const listRef = useRef<FlatList<DisplayMessage>>(null);

  const provider: ProviderConfig | null = settings
    ? findProvider(settings, settings.activeProviderId)
    : null;
  const activeModel =
    settings && provider ? (settings.models[provider.id] ?? '') : '';

  const scrollToLatest = useCallback(() => {
    listRef.current?.scrollToEnd({ animated: true });
  }, []);

  // Keep the latest message visible when the keyboard opens (the layout
  // shrinks under KeyboardAvoidingView, so re-scroll once it settles).
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(scrollToLatest, 50);
    });
    return () => sub.remove();
  }, [scrollToLatest]);

  const refreshKeyState = useCallback(async (providerId: string | null) => {
    if (!providerId) {
      setHasKey(false);
      return;
    }
    const key = await getApiKey(providerId);
    setHasKey(!!key);
  }, []);

  const load = useCallback(async () => {
    const loaded = await loadAgentSettings();
    setSettings(loaded);
    await refreshKeyState(loaded.activeProviderId);
  }, [refreshKeyState]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const persist = useCallback(
    async (next: AgentSettings) => {
      setSettings(next);
      await saveAgentSettings(next);
    },
    [],
  );

  function pushDisplay(role: DisplayMessage['role'], text: string) {
    setDisplay((prev) => [...prev, { id: nextDisplayId(), role, text }]);
  }

  // -------------------------------------------------------------------------
  // Provider settings actions
  // -------------------------------------------------------------------------

  async function selectProvider(providerId: string) {
    if (!settings) return;
    setModels([]);
    setKeyInput('');
    await persist({ ...settings, activeProviderId: providerId });
    await refreshKeyState(providerId);
  }

  async function saveKey() {
    if (!provider || !keyInput.trim()) {
      Alert.alert('API Key ထည့်ပါ', 'Key အရင် ရိုက်ထည့်ပါ။');
      return;
    }
    setSettingsBusy(true);
    try {
      await setApiKey(provider.id, keyInput.trim());
      setKeyInput('');
      setHasKey(true);
      Alert.alert('သိမ်းပြီး', `${provider.name} အတွက် API key သိမ်းထားပါပြီ။`);
    } finally {
      setSettingsBusy(false);
    }
  }

  async function removeKey() {
    if (!provider) return;
    setSettingsBusy(true);
    try {
      await deleteApiKey(provider.id);
      setHasKey(false);
      setModels([]);
    } finally {
      setSettingsBusy(false);
    }
  }

  async function addCustomProvider() {
    if (!settings) return;
    const name = customName.trim();
    const baseUrl = normalizeBaseUrl(customUrl);
    if (!name || !/^https?:\/\//.test(baseUrl)) {
      Alert.alert(
        'မမှန်ပါ',
        'အမည်နှင့် http(s) နဲ့ စတဲ့ base URL ထည့်ပါ။',
      );
      return;
    }
    const custom: ProviderConfig = {
      id: `custom-${newId()}`,
      name,
      baseUrl,
      custom: true,
    };
    setCustomName('');
    setCustomUrl('');
    await persist({
      ...settings,
      customProviders: [...settings.customProviders, custom],
      activeProviderId: custom.id,
    });
    await refreshKeyState(custom.id);
  }

  async function removeCustomProvider() {
    if (!settings || !provider?.custom) return;
    await deleteApiKey(provider.id);
    const modelsNext = { ...settings.models };
    delete modelsNext[provider.id];
    await persist({
      customProviders: settings.customProviders.filter(
        (p) => p.id !== provider.id,
      ),
      activeProviderId: null,
      models: modelsNext,
    });
    setHasKey(false);
    setModels([]);
  }

  async function loadModels() {
    if (!provider) return;
    const key = await getApiKey(provider.id);
    if (!key) {
      Alert.alert('API Key မရှိပါ', 'အရင် API key ထည့်သိမ်းပါ။');
      return;
    }
    setSettingsBusy(true);
    try {
      const list = await fetchModels(provider.baseUrl, key);
      setModels(list);
      if (list.length === 0) {
        Alert.alert('Model မတွေ့ပါ', 'Model စာရင်း ဗလာ ပြန်လာပါတယ်။ Model id ကို ကိုယ်တိုင် ရိုက်ထည့်နိုင်ပါတယ်။');
      }
    } catch {
      Alert.alert(
        'ရယူ၍မရပါ',
        'Model စာရင်း ရယူတာ မအောင်မြင်ပါ။ Internet နဲ့ API key ကို စစ်ပါ။',
      );
    } finally {
      setSettingsBusy(false);
    }
  }

  async function chooseModel(model: string) {
    if (!settings || !provider || !model.trim()) return;
    await persist({
      ...settings,
      models: { ...settings.models, [provider.id]: model.trim() },
    });
  }

  // -------------------------------------------------------------------------
  // Chat
  // -------------------------------------------------------------------------

  function waitForDecision(): Promise<boolean> {
    return new Promise((resolve) => {
      decisionRef.current = resolve;
    });
  }

  function decide(confirmed: boolean) {
    setConfirmation(null);
    const resolve = decisionRef.current;
    decisionRef.current = null;
    resolve?.(confirmed);
  }

  function resetChat() {
    historyRef.current = [{ role: 'system', content: AGENT_SYSTEM_PROMPT }];
    setDisplay([]);
    setConfirmation(null);
  }

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    if (!provider) {
      pushDisplay(
        'notice',
        '⚙️ အရင် provider တစ်ခု ရွေးပါ။ အပေါ်က ⚙️ ဆက်တင် မှာ ရွေးနိုင်ပါတယ်။',
      );
      setShowSettings(true);
      return;
    }
    const key = await getApiKey(provider.id);
    if (!key) {
      pushDisplay(
        'notice',
        `🔑 ${provider.name} အတွက် API key မထည့်ရသေးပါ။ ⚙️ ဆက်တင် မှာ key ထည့်သိမ်းပါ။`,
      );
      setShowSettings(true);
      return;
    }
    if (!activeModel) {
      pushDisplay(
        'notice',
        '🤖 Model မရွေးရသေးပါ။ ⚙️ ဆက်တင် မှာ model စာရင်း ရယူပြီး ရွေးပါ (သို့) model id ရိုက်ထည့်ပါ။',
      );
      setShowSettings(true);
      return;
    }

    setInput('');
    pushDisplay('user', text);
    historyRef.current.push({ role: 'user', content: text });
    setBusy(true);
    try {
      const repo = getAppRepository();
      await repo.init();
      let rounds = 0;
      let finished = false;
      while (!finished && rounds < MAX_TOOL_ROUNDS) {
        rounds += 1;
        const response = await sendChatCompletion(provider.baseUrl, key, {
          model: activeModel,
          messages: historyRef.current,
          tools: AGENT_TOOLS,
        });
        const assistantMessage: ChatMessage = {
          role: 'assistant',
          content: response.content,
          ...(response.toolCalls.length > 0
            ? {
                tool_calls: response.toolCalls.map((c) => ({
                  id: c.id,
                  type: 'function' as const,
                  function: {
                    name: c.name,
                    arguments: JSON.stringify(c.arguments),
                  },
                })),
              }
            : {}),
        };
        historyRef.current.push(assistantMessage);

        if (response.toolCalls.length === 0) {
          if (response.content) {
            pushDisplay('assistant', response.content);
          }
          finished = true;
          break;
        }

        for (const call of response.toolCalls) {
          const attempt = await attemptToolCall(repo, call);
          if (attempt.status === 'done') {
            historyRef.current.push({
              role: 'tool',
              tool_call_id: attempt.callId,
              content: attempt.result,
            });
          } else if (attempt.status === 'error') {
            historyRef.current.push({
              role: 'tool',
              tool_call_id: attempt.callId,
              content: JSON.stringify({ error: attempt.message }),
            });
          } else {
            // Write: show the confirmation card and wait for the owner.
            let tripName = attempt.pending.tripId;
            try {
              const trip = await getTrip(repo, attempt.pending.tripId);
              tripName = trip.name;
            } catch {
              // Unknown trip: the card shows the id; confirming will surface
              // the service error back to the model.
            }
            setConfirmation({
              pending: attempt.pending,
              summary: formatPendingWriteSummary(
                attempt.pending,
                tripName,
              ),
            });
            const confirmed = await waitForDecision();
            if (confirmed) {
              try {
                const result = await confirmPendingWrite(
                  repo,
                  attempt.pending,
                );
                historyRef.current.push({
                  role: 'tool',
                  tool_call_id: attempt.pending.callId,
                  content: result,
                });
                pushDisplay('notice', '✅ သိမ်းပြီးပါပြီ။');
              } catch (e) {
                historyRef.current.push({
                  role: 'tool',
                  tool_call_id: attempt.pending.callId,
                  content: JSON.stringify({
                    error:
                      e instanceof Error ? e.message : 'save failed',
                  }),
                });
                pushDisplay(
                  'notice',
                  '⚠️ သိမ်း၍မရပါ။ ခရီးစဉ် အခြေအနေ (သွားနေဆဲ ဖြစ်ရပါမယ်) ကို စစ်ပါ။',
                );
              }
            } else {
              historyRef.current.push({
                role: 'tool',
                tool_call_id: attempt.pending.callId,
                content: JSON.stringify({
                  cancelled: true,
                  note: 'The owner declined this change. Do not retry it; acknowledge the cancellation.',
                }),
              });
              pushDisplay('notice', '🚫 မသိမ်းပါ — ပယ်ချလိုက်ပါပြီ။');
            }
          }
        }
      }
      if (!finished && rounds >= MAX_TOOL_ROUNDS) {
        pushDisplay(
          'notice',
          '⏱️ အဆင့် များသွားလို့ ရပ်လိုက်ပါတယ်။ ထပ်မေးနိုင်ပါတယ်။',
        );
      }
    } catch (e) {
      if (e instanceof AgentApiError && e.status === 401) {
        pushDisplay(
          'notice',
          '🔑 API key မမှန်ပါ (သို့) သက်တမ်းကုန်နေနိုင်ပါတယ်။ ဆက်တင် မှာ key ပြန်စစ်ပါ။',
        );
      } else {
        pushDisplay(
          'notice',
          '📡 ဆက်သွယ်၍မရပါ။ Internet ချိတ်ဆက်မှုကို စစ်ပြီး ထပ်ကြိုးစားပါ။',
        );
      }
    } finally {
      setBusy(false);
    }
  }

  // -------------------------------------------------------------------------
  // Render pieces
  // -------------------------------------------------------------------------

  const providers = settings ? allProviders(settings) : [];
  const needsSetup = !provider || !hasKey || !activeModel;

  function renderMessage(item: DisplayMessage) {
    if (item.role === 'user') {
      return (
        <View style={styles.userRow}>
          <View style={styles.userBubble}>
            <Text style={styles.userText}>{item.text}</Text>
          </View>
        </View>
      );
    }
    if (item.role === 'assistant') {
      return (
        <View style={styles.agentRow}>
          <Image source={AGENT_LOGO} style={styles.avatar} />
          <Text style={styles.agentText}>{item.text}</Text>
        </View>
      );
    }
    return (
      <View style={styles.noticeRow}>
        <View style={styles.noticePill}>
          <Text style={styles.noticeText}>{item.text}</Text>
        </View>
      </View>
    );
  }

  const listFooter = (
    <>
      {confirmation ? (
        <View style={styles.confirmCard}>
          <Text style={styles.confirmTitle}>⚠️ သိမ်းခင် အတည်ပြုပါ</Text>
          <Text style={styles.confirmBody}>{confirmation.summary}</Text>
          <View style={styles.confirmButtons}>
            <Pressable
              style={[styles.confirmButton, styles.confirmButtonOk]}
              onPress={() => decide(true)}
            >
              <Text style={styles.confirmButtonOkText}>✓ သိမ်းမယ်</Text>
            </Pressable>
            <Pressable
              style={[styles.confirmButton, styles.confirmButtonNo]}
              onPress={() => decide(false)}
            >
              <Text style={styles.confirmButtonNoText}>မသိမ်းဘူး</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      {busy && !confirmation ? (
        <View style={styles.agentRow}>
          <Image source={AGENT_LOGO} style={styles.avatar} />
          <Text style={styles.typingText}>စဉ်းစားနေတယ်…</Text>
        </View>
      ) : null}
    </>
  );

  const emptyState = (
    <View style={styles.emptyWrap}>
      <Image source={AGENT_LOGO} style={styles.emptyLogo} />
      <Text style={styles.emptyTitle}>ကုန်ကား Agent</Text>
      <Text style={styles.emptyText}>
        ခရီးစဉ် အမြတ် မေးပါ, စာရင်း ထည့်ခိုင်းပါ — သိမ်းခင် အတည်ပြုချက်
        တောင်းမယ်
      </Text>
      {needsSetup ? (
        <Pressable
          style={styles.emptySetupButton}
          onPress={() => setShowSettings(true)}
        >
          <Text style={styles.emptySetupText}>
            ⚙️ Provider · API key · Model သတ်မှတ်ရန်
          </Text>
        </Pressable>
      ) : null}
    </View>
  );

  const settingsBody = settings ? (
    <ScrollView
      style={styles.settingsPanel}
      contentContainerStyle={styles.settingsContent}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.settingsLabel}>Provider ရွေးပါ</Text>
      <View style={styles.chipRow}>
        {providers.map((p) => {
          const selected = provider?.id === p.id;
          return (
            <Pressable
              key={p.id}
              style={[styles.chip, selected && styles.chipSelected]}
              onPress={() => void selectProvider(p.id)}
            >
              <Text
                style={[
                  styles.chipText,
                  selected && styles.chipTextSelected,
                ]}
              >
                {p.name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {provider ? (
        <>
          <Text style={styles.settingsHint}>{provider.baseUrl}</Text>
          <Text style={styles.settingsLabel}>API Key</Text>
          <Text style={styles.settingsHint}>
            {hasKey
              ? '✅ Key သိမ်းထားပြီး (ဖုန်းရဲ့ လုံခြုံတဲ့ နေရာမှာပဲ ရှိပါတယ်)'
              : 'Key မထည့်ရသေးပါ'}
          </Text>
          <TextInput
            style={styles.textInput}
            value={keyInput}
            onChangeText={setKeyInput}
            placeholder="API key အသစ် ရိုက်ထည့်ပါ"
            placeholderTextColor={COLORS.textFaint}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
          <View style={styles.buttonRow}>
            <Pressable
              style={[styles.smallButton, styles.smallButtonPrimary]}
              onPress={() => void saveKey()}
              disabled={settingsBusy}
            >
              <Text style={styles.smallButtonPrimaryText}>
                Key သိမ်းမည်
              </Text>
            </Pressable>
            {hasKey ? (
              <Pressable
                style={[styles.smallButton, styles.smallButtonNeutral]}
                onPress={() => void removeKey()}
                disabled={settingsBusy}
              >
                <Text style={styles.smallButtonNeutralText}>
                  Key ဖျက်မည်
                </Text>
              </Pressable>
            ) : null}
            {provider.custom ? (
              <Pressable
                style={[styles.smallButton, styles.smallButtonDanger]}
                onPress={() => void removeCustomProvider()}
                disabled={settingsBusy}
              >
                <Text style={styles.smallButtonDangerText}>
                  Provider ဖျက်မည်
                </Text>
              </Pressable>
            ) : null}
          </View>

          <Text style={styles.settingsLabel}>Model</Text>
          <Text style={styles.settingsHint}>
            {activeModel
              ? `ရွေးထားသော model: ${activeModel}`
              : 'Model မရွေးရသေးပါ'}
          </Text>
          <Pressable
            style={[styles.smallButton, styles.smallButtonPrimary]}
            onPress={() => void loadModels()}
            disabled={settingsBusy}
          >
            {settingsBusy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.smallButtonPrimaryText}>
                Model စာရင်း ရယူမည်
              </Text>
            )}
          </Pressable>
          {models.length > 0 ? (
            <View style={styles.modelList}>
              {models.map((m) => (
                <Pressable
                  key={m}
                  style={[
                    styles.modelRow,
                    m === activeModel && styles.modelRowSelected,
                  ]}
                  onPress={() => void chooseModel(m)}
                >
                  <Text
                    style={[
                      styles.modelRowText,
                      m === activeModel && styles.modelRowTextSelected,
                    ]}
                  >
                    {m}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={styles.manualRow}>
            <TextInput
              style={[styles.textInput, styles.manualInput]}
              value={manualModel}
              onChangeText={setManualModel}
              placeholder="Model id ကိုယ်တိုင် ရိုက်ထည့်ရန်"
              placeholderTextColor={COLORS.textFaint}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Pressable
              style={[styles.smallButton, styles.smallButtonNeutral]}
              onPress={() => {
                void chooseModel(manualModel);
                setManualModel('');
              }}
            >
              <Text style={styles.smallButtonNeutralText}>ရွေးမည်</Text>
            </Pressable>
          </View>
        </>
      ) : null}

      <Text style={styles.settingsLabel}>Custom Provider ထည့်ရန်</Text>
      <TextInput
        style={styles.textInput}
        value={customName}
        onChangeText={setCustomName}
        placeholder="အမည် (ဥပမာ: My Server)"
        placeholderTextColor={COLORS.textFaint}
      />
      <TextInput
        style={styles.textInput}
        value={customUrl}
        onChangeText={setCustomUrl}
        placeholder="Base URL (ဥပမာ: https://example.com/v1)"
        placeholderTextColor={COLORS.textFaint}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Pressable
        style={[styles.smallButton, styles.smallButtonPrimary]}
        onPress={() => void addCustomProvider()}
        disabled={settingsBusy}
      >
        <Text style={styles.smallButtonPrimaryText}>＋ ထည့်မည်</Text>
      </Pressable>
    </ScrollView>
  ) : (
    <View style={styles.settingsLoading}>
      <ActivityIndicator color={COLORS.primary} />
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={styles.keyboardContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <View style={styles.headerRow}>
        <Pressable
          style={styles.modelPill}
          onPress={() => setShowSettings(true)}
        >
          <Text style={styles.modelPillText} numberOfLines={1}>
            {provider
              ? `${provider.name} · ${activeModel || 'model မရွေးရသေး'}`
              : 'Provider ရွေးပါ'}
            {'  '}▾
          </Text>
        </Pressable>
        <Pressable style={styles.headerButton} onPress={resetChat}>
          <Text style={styles.headerButtonText}>🗑 အသစ်</Text>
        </Pressable>
        <Pressable
          style={styles.headerButton}
          onPress={() => setShowSettings(true)}
        >
          <Text style={styles.gearIcon}>⚙️</Text>
        </Pressable>
      </View>

      <FlatList
        ref={listRef}
        style={styles.chatList}
        contentContainerStyle={[
          styles.chatContent,
          display.length === 0 && styles.chatContentEmpty,
        ]}
        data={display}
        keyExtractor={(m) => String(m.id)}
        ListEmptyComponent={emptyState}
        ListFooterComponent={listFooter}
        onContentSizeChange={scrollToLatest}
        renderItem={({ item }) => renderMessage(item)}
      />

      <View style={styles.composerWrap}>
        <View style={styles.composerPill}>
          <TextInput
            style={styles.chatInput}
            value={input}
            onChangeText={setInput}
            placeholder="စာရိုက်ပါ…"
            placeholderTextColor={COLORS.textFaint}
            multiline
          />
          <Pressable
            style={[
              styles.sendButton,
              (busy || !input.trim()) && styles.sendButtonDisabled,
            ]}
            onPress={() => void send()}
            disabled={busy || !input.trim()}
          >
            <Text style={styles.sendButtonText}>↑</Text>
          </Pressable>
        </View>
        <Text style={styles.composerHint}>
          Agent က စာရင်း မသိမ်းခင် အတည်ပြုချက် အရင် တောင်းမယ်
        </Text>
      </View>

      <Modal
        visible={showSettings}
        animationType="slide"
        onRequestClose={() => setShowSettings(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalContainer}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>⚙️ ဆက်တင်</Text>
            <Pressable
              style={styles.headerButton}
              onPress={() => setShowSettings(false)}
            >
              <Text style={styles.headerButtonText}>✕ ပိတ်ရန်</Text>
            </Pressable>
          </View>
          {settingsBody}
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardContainer: { flex: 1, backgroundColor: '#fff' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eeeeee',
    backgroundColor: '#fff',
  },
  modelPill: {
    flex: 1,
    backgroundColor: '#f4f4f4',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  modelPillText: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  headerButton: {
    backgroundColor: '#f4f4f4',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerButtonText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.badgeMutedText,
  },
  gearIcon: { fontSize: 15 },
  chatList: { flex: 1, backgroundColor: '#fff' },
  chatContent: { padding: 14, paddingBottom: 16 },
  chatContentEmpty: { flexGrow: 1, justifyContent: 'center' },
  userRow: { alignItems: 'flex-end', marginBottom: 12 },
  userBubble: {
    backgroundColor: '#f4f4f4',
    borderRadius: 18,
    borderBottomRightRadius: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    maxWidth: '82%',
  },
  userText: { fontSize: 14.5, color: '#111111', lineHeight: 21 },
  agentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 12,
    paddingRight: 24,
  },
  avatar: { width: 28, height: 28, borderRadius: 8, marginTop: 1 },
  agentText: {
    flex: 1,
    fontSize: 14.5,
    color: '#111111',
    lineHeight: 21,
    paddingTop: 3,
  },
  typingText: {
    flex: 1,
    fontSize: 14,
    color: COLORS.textMuted,
    paddingTop: 5,
  },
  noticeRow: { alignItems: 'center', marginBottom: 12 },
  noticePill: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7,
    maxWidth: '92%',
  },
  noticeText: {
    fontSize: 12.5,
    color: '#92400e',
    lineHeight: 18,
    textAlign: 'center',
  },
  emptyWrap: { alignItems: 'center', paddingHorizontal: 28 },
  emptyLogo: { width: 72, height: 72, borderRadius: 16, marginBottom: 14 },
  emptyTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.text,
    marginBottom: 8,
  },
  emptyText: {
    textAlign: 'center',
    color: COLORS.textMuted,
    fontSize: 13.5,
    lineHeight: 21,
  },
  emptySetupButton: {
    marginTop: 16,
    backgroundColor: '#f4f4f4',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  emptySetupText: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  confirmCard: {
    borderWidth: 1.5,
    borderColor: '#f5a623',
    backgroundColor: '#fffaf0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  confirmTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#9a6a00',
    marginBottom: 6,
  },
  confirmBody: {
    fontSize: 14,
    color: COLORS.text,
    lineHeight: 21,
    marginBottom: 10,
  },
  confirmButtons: { flexDirection: 'row', gap: 8 },
  confirmButton: {
    flex: 1,
    borderRadius: 999,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmButtonOk: { backgroundColor: '#111111' },
  confirmButtonOkText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  confirmButtonNo: { backgroundColor: '#eeeeee' },
  confirmButtonNoText: {
    color: '#333333',
    fontSize: 13.5,
    fontWeight: '700',
  },
  composerWrap: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 6,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#eeeeee',
  },
  composerPill: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    backgroundColor: '#f4f4f4',
    borderRadius: 26,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
  },
  chatInput: {
    flex: 1,
    fontSize: 15,
    color: COLORS.text,
    maxHeight: 110,
    paddingVertical: 7,
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: { backgroundColor: '#c9c9c9' },
  sendButtonText: { color: '#fff', fontSize: 18, fontWeight: '800' },
  composerHint: {
    textAlign: 'center',
    fontSize: 11,
    color: '#aaaaaa',
    paddingTop: 6,
    paddingBottom: 2,
  },
  modalContainer: { flex: 1, backgroundColor: COLORS.background },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  modalTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  settingsLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsPanel: { flex: 1, backgroundColor: COLORS.background },
  settingsContent: { padding: 14, paddingBottom: 40 },
  settingsLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.textMuted,
    marginTop: 14,
    marginBottom: 6,
  },
  settingsHint: { fontSize: 12, color: COLORS.textFaint, marginBottom: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipSelected: {
    backgroundColor: COLORS.selectedBg,
    borderColor: COLORS.primary,
  },
  chipText: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  chipTextSelected: { color: COLORS.primary },
  textInput: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.text,
    marginBottom: 8,
  },
  buttonRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  smallButton: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },
  smallButtonPrimary: { backgroundColor: COLORS.primary },
  smallButtonPrimaryText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  smallButtonNeutral: { backgroundColor: COLORS.badgeMutedBg },
  smallButtonNeutralText: {
    color: COLORS.badgeMutedText,
    fontSize: 13,
    fontWeight: '800',
  },
  smallButtonDanger: { backgroundColor: '#fee2e2' },
  smallButtonDangerText: {
    color: COLORS.expense,
    fontSize: 13,
    fontWeight: '800',
  },
  modelList: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 8,
    overflow: 'hidden',
  },
  modelRow: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modelRowSelected: { backgroundColor: COLORS.selectedBg },
  modelRowText: { fontSize: 13, color: COLORS.text },
  modelRowTextSelected: { color: COLORS.primary, fontWeight: '700' },
  manualRow: { flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center' },
  manualInput: { flex: 1, marginBottom: 0 },
});
