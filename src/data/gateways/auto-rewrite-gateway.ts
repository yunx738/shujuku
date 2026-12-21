/**
 * data/gateways/auto-rewrite-gateway.ts — SillyTavern-Auto-Rewrite 只读状态网关
 *
 * 只读识别宿主窗口与消息 extra 上的 SillyTavern-Auto-Rewrite 运行时及事务标记，
 * 不改写任何宿主或第三方扩展字段。
 */

import { topLevelWindow_ACU } from '../../shared/env';
import { SillyTavern_API_ACU } from '../../shared/host-api';

const AUTO_REWRITE_RUNTIME_SYMBOL = Symbol.for('st.auto-rewrite.standalone');
const AUTO_REWRITE_SETTINGS_KEY = 'rewrite_writer';
const AUTO_REWRITE_INPLACE_FIELD = 'auto_rewrite_inplace';
const AUTO_REWRITE_TEMP_FIELD = 'auto_rewrite_temporary';
const AUTO_REWRITE_REVISION_FIELD = 'auto_rewrite_revision';
const ELIGIBLE_GENERATION_TYPES = new Set<unknown>([undefined, 'normal', 'regenerate', 'swipe']);

export interface AutoRewriteInplaceMarker_ACU {
  id: string;
  index?: number;
}

export interface AutoRewriteActiveInplace_ACU {
  id: string;
  index: number;
  message: any;
}

export interface AutoRewriteActiveTemporary_ACU {
  id: string;
  sourceIndex: number;
  feedbackIndex: number;
}

export interface AutoRewriteRevisionMarker_ACU {
  id: string;
  originalSwipe: number;
  sourceSwipe: number;
  rewrittenSwipe: number;
  automatic: boolean;
  inplace: boolean;
  stopped: boolean;
}

function resolveHostWindow_ACU(): any {
  return topLevelWindow_ACU || (typeof window !== 'undefined' ? window : globalThis);
}

function resolveHostContext_ACU(hostWin = resolveHostWindow_ACU()): any {
  try {
    return hostWin?.SillyTavern?.getContext?.() ?? SillyTavern_API_ACU ?? null;
  } catch {
    return SillyTavern_API_ACU ?? null;
  }
}

function isDisabledInExtensionSettings_ACU(extensionSettings: any): boolean {
  const disabled = extensionSettings?.disabledExtensions;
  if (!Array.isArray(disabled)) return false;
  return disabled.some((entry) => {
    const text = String(entry ?? '').trim();
    return text === 'SillyTavern-Auto-Rewrite' || text.endsWith('/SillyTavern-Auto-Rewrite');
  });
}

function isAutoRewriteUiMountedOrHeadless_ACU(hostWin: any): boolean {
  const doc = hostWin?.document;
  if (!doc || typeof doc.getElementById !== 'function') return true;
  if (doc.getElementById('auto-rewrite-settings-entry') || doc.getElementById('auto-rewrite-settings-menu')) {
    return true;
  }
  const hasHostExtensionMountRoot = Boolean(
    doc.getElementById('extensions_settings2')
      || doc.getElementById('extensions_settings')
      || doc.getElementById('extensionsMenu'),
  );
  return !hasHostExtensionMountRoot;
}

export function isAutoRewriteRuntimeActive_ACU(): boolean {
  try {
    const hostWin = resolveHostWindow_ACU();
    const hasRuntime = Boolean(hostWin?.[AUTO_REWRITE_RUNTIME_SYMBOL] || (globalThis as any)?.[AUTO_REWRITE_RUNTIME_SYMBOL]);
    if (!hasRuntime) return false;
    const ctx = resolveHostContext_ACU(hostWin);
    const extensionSettings = ctx?.extensionSettings ?? (SillyTavern_API_ACU as any)?.extensionSettings;
    if (isDisabledInExtensionSettings_ACU(extensionSettings)) return false;
    return isAutoRewriteUiMountedOrHeadless_ACU(hostWin);
  } catch {
    return false;
  }
}

function isSingleCharacterChat_ACU(ctx: any): boolean {
  const groupId = ctx?.groupId ?? (SillyTavern_API_ACU as any)?.groupId;
  if (groupId !== null && groupId !== undefined && String(groupId).trim() !== '') return false;
  const characterId = ctx?.characterId ?? (SillyTavern_API_ACU as any)?.characterId ?? SillyTavern_API_ACU?.this_chid;
  if (characterId === null || characterId === undefined) return false;
  const normalized = String(characterId).trim();
  return normalized !== '' && normalized !== 'null' && normalized !== 'undefined';
}

function resolveBindingContext_ACU(ctx: any): { presetKey: string | null; avatar: string | null } {
  const rawApi = ctx?.mainApi === 'koboldhorde' ? 'kobold' : ctx?.mainApi;
  let presetName = '';
  try {
    presetName = String(ctx?.getPresetManager?.(rawApi)?.getSelectedPresetName?.() ?? '');
  } catch { /* ignore */ }
  const presetKey = rawApi && presetName ? JSON.stringify([rawApi, presetName]) : null;
  const characterId = ctx?.characterId ?? SillyTavern_API_ACU?.this_chid;
  const characters = ctx?.characters ?? SillyTavern_API_ACU?.characters;
  const character = characterId !== null && characterId !== undefined ? characters?.[characterId] : null;
  const avatar = typeof character?.avatar === 'string' && character.avatar ? character.avatar : null;
  return { presetKey, avatar };
}

function matchesFeedbackEntry_ACU(entry: any, binding: { presetKey: string | null; avatar: string | null }): boolean {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.enabled === false) return false;
  if (typeof entry.content !== 'string' || !entry.content.trim()) return false;
  if (entry.always === true) return true;
  const presets = Array.isArray(entry.presets) ? entry.presets : [];
  const characters = Array.isArray(entry.characters) ? entry.characters : [];
  if (presets.length + characters.length === 0) return false;
  const presetMatched = Boolean(
    binding.presetKey
      && presets.some((item: any) => item && JSON.stringify([item.api, item.name]) === binding.presetKey),
  );
  const charMatched = Boolean(
    binding.avatar
      && characters.some((item: any) => item && item.avatar === binding.avatar),
  );
  return entry.match === 'all'
    ? (!presets.length || presetMatched) && (!characters.length || charMatched)
    : presetMatched || charMatched;
}

function hasEffectiveFeedbackConfigured_ACU(rewriteSettings: any, ctx: any, hostWin: any): boolean {
  try {
    const quickInput = hostWin?.document?.querySelector?.('[data-quick-input]') as HTMLTextAreaElement | HTMLInputElement | null;
    const quickMode = (hostWin?.document?.querySelector?.('[data-quick-mode]') as HTMLElement | null)?.dataset?.mode;
    const hasQuickText = Boolean(quickInput && typeof quickInput.value === 'string' && quickInput.value.trim());
    if (hasQuickText) return true;
    if (quickMode === 'replace') return false;

    if (rewriteSettings?.feedbackLibraryVersion !== 1 || !Array.isArray(rewriteSettings?.feedbackEntries)) {
      return typeof rewriteSettings?.feedback !== 'string' || rewriteSettings.feedback.trim().length > 0;
    }
    const binding = resolveBindingContext_ACU(ctx);
    return rewriteSettings.feedbackEntries.some((entry: any) => matchesFeedbackEntry_ACU(entry, binding));
  } catch {
    return true;
  }
}

export function readAutoRewriteInplaceTransaction_ACU(message: unknown): AutoRewriteInplaceMarker_ACU | null {
  if (!message || typeof message !== 'object') return null;
  const msg = message as Record<string, any>;
  const direct = msg.extra?.[AUTO_REWRITE_INPLACE_FIELD];
  if (direct && typeof direct === 'object' && typeof direct.id === 'string' && direct.id.trim()) {
    return {
      id: direct.id,
      ...(Number.isInteger(direct.index) ? { index: direct.index } : {}),
    };
  }
  if (Array.isArray(msg.swipe_info)) {
    for (const entry of msg.swipe_info) {
      const record = entry?.extra?.[AUTO_REWRITE_INPLACE_FIELD];
      if (record && typeof record === 'object' && typeof record.id === 'string' && record.id.trim()) {
        return {
          id: record.id,
          ...(Number.isInteger(record.index) ? { index: record.index } : {}),
        };
      }
    }
  }
  return null;
}

export function findActiveAutoRewriteInplace_ACU(chat: unknown): AutoRewriteActiveInplace_ACU | null {
  if (!Array.isArray(chat)) return null;
  for (let i = chat.length - 1; i >= 0; i--) {
    const marker = readAutoRewriteInplaceTransaction_ACU(chat[i]);
    if (marker) {
      return { id: marker.id, index: i, message: chat[i] };
    }
  }
  return null;
}

export function isAutoRewriteTemporaryMessage_ACU(message: unknown): boolean {
  if (!message || typeof message !== 'object') return false;
  const raw = (message as Record<string, any>).extra?.[AUTO_REWRITE_TEMP_FIELD];
  return Boolean(raw && typeof raw === 'object' && typeof raw.id === 'string' && raw.id.trim());
}

export function findActiveAutoRewriteTemporary_ACU(chat: unknown): AutoRewriteActiveTemporary_ACU | null {
  if (!Array.isArray(chat)) return null;
  for (let i = chat.length - 1; i >= 0; i--) {
    const raw = chat[i]?.extra?.[AUTO_REWRITE_TEMP_FIELD];
    if (raw && typeof raw === 'object' && typeof raw.id === 'string' && raw.id.trim() && Number.isInteger(raw.sourceIndex) && raw.sourceIndex >= 0) {
      return { id: raw.id, sourceIndex: raw.sourceIndex, feedbackIndex: i };
    }
  }
  return null;
}

export function readAutoRewriteRevision_ACU(message: unknown): AutoRewriteRevisionMarker_ACU | null {
  if (!message || typeof message !== 'object') return null;
  const raw = (message as Record<string, any>).extra?.[AUTO_REWRITE_REVISION_FIELD];
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (!Number.isInteger(raw.rewrittenSwipe) || raw.rewrittenSwipe < 0) return null;
  const sourceSwipe = Number.isInteger(raw.sourceSwipe) && raw.sourceSwipe >= 0 ? raw.sourceSwipe : 0;
  const originalSwipe = Number.isInteger(raw.originalSwipe) && raw.originalSwipe >= 0 ? raw.originalSwipe : sourceSwipe;
  return {
    id: raw.id,
    originalSwipe,
    sourceSwipe,
    rewrittenSwipe: raw.rewrittenSwipe,
    automatic: Boolean(raw.automatic),
    inplace: Boolean(raw.inplace),
    stopped: Boolean(raw.stopped),
  };
}

export function willAutoRewriteFirstPass_ACU(options: {
  chat: unknown;
  messageId: unknown;
  messageType?: string;
  generationType?: unknown;
  automaticTrigger?: boolean;
  quietLike?: boolean;
}): boolean {
  const { chat, messageId, messageType, generationType, automaticTrigger, quietLike } = options;
  if (messageType === 'first_message' || automaticTrigger || quietLike) return false;
  if (!ELIGIBLE_GENERATION_TYPES.has(generationType)) return false;
  if (!Array.isArray(chat) || chat.length === 0) return false;
  const index = typeof messageId === 'number' ? messageId : Number(messageId);
  if (!Number.isInteger(index) || index !== chat.length - 1) return false;
  const message = chat[index];
  if (!message || message.is_user || message.is_system) return false;
  const text = typeof message.mes === 'string' ? message.mes.trim() : '';
  if (!text || text === '...') return false;
  if (findActiveAutoRewriteInplace_ACU(chat) || findActiveAutoRewriteTemporary_ACU(chat)) return false;

  if (!isAutoRewriteRuntimeActive_ACU()) return false;
  const hostWin = resolveHostWindow_ACU();
  const rewriteApi = hostWin?.AutoRewriteAPI ?? (globalThis as any)?.AutoRewriteAPI;
  if (rewriteApi && typeof rewriteApi.isPendingForMessage === 'function' && typeof rewriteApi.isRewriting === 'function') {
    if (!rewriteApi.isPendingForMessage(index) && !rewriteApi.isRewriting(index)) return false;
  }
  const ctx = resolveHostContext_ACU(hostWin);
  if (!isSingleCharacterChat_ACU(ctx)) return false;
  const extensionSettings = ctx?.extensionSettings ?? (SillyTavern_API_ACU as any)?.extensionSettings;
  const rewriteSettings = extensionSettings?.[AUTO_REWRITE_SETTINGS_KEY];
  if (rewriteSettings?.auto !== true) return false;
  return hasEffectiveFeedbackConfigured_ACU(rewriteSettings, ctx, hostWin);
}
