/**
 * 酒馆设置保存确认。
 *
 * ST 与 TT 的 getContext() 只暴露无返回值的 saveSettingsDebounced；宿主只在 saveSettings 成功后发出
 * SETTINGS_UPDATED（ST script.js:8110，TT script.js:9572），失败不发，事件也不带请求身份。
 * 每次写入记录 confirmAfter：防抖保存为写入时刻 + 宿主防抖时长，直接保存为写入时刻。
 * 只有不早于 confirmAfter 的事件才确认写入；更早的事件可能来自写入前已发起的保存，
 * 或来自取消防抖的生命周期 flush，此时补发一次保存再等待。confirmAfter + 10 秒仍未确认即为未落盘。
 */
import { topLevelWindow_ACU } from '../../shared/env';
import { logError_ACU, logWarn_ACU } from '../../shared/utils';

export type SettingsPersistenceState_ACU = 'confirmed' | 'pending' | 'unsaved' | 'unconfirmable';

export type SettingsPersistenceSnapshot_ACU = {
    state: SettingsPersistenceState_ACU;
    latestWriteSeq: number;
    confirmedWriteSeq: number;
    /** 最近一次同步失败（找不到保存函数、调用或补发抛错）对应的写入序号。 */
    lastFailedWriteSeq: number;
    lastWriteAt: number;
};

export type SettingsWriteOptions_ACU = {
    /** true：宿主 saveSettings 立即保存；false：saveSettingsDebounced 尾触发保存。 */
    direct: boolean;
    /** 收到早于 confirmAfter 的事件或超时静默重试时补发保存。 */
    resave: () => void;
    /** 调用宿主保存函数前记录的时间戳，避免防抖起点早于登记时刻。 */
    startedAt?: number;
    /** 超时准备报警前可选的只读服务器落盘核对：返回 true 表示服务端已写入目标标记。 */
    verifyPersisted?: () => Promise<boolean>;
};

/** ST 与 TT 的 DEFAULT_SAVE_EDIT_TIMEOUT 均为 debounce_timeout.relaxed。 */
export const HOST_SETTINGS_DEBOUNCE_MS_ACU = 1000;
export const SETTINGS_CONFIRM_GRACE_MS_ACU = 30_000;
export const SETTINGS_RETRY_CONFIRM_GRACE_MS_ACU = 15_000;
export const SETTINGS_MAX_RESAVES_ACU = 2;
export const SETTINGS_MAX_TIMEOUT_RESAVES_ACU = 2;

let state_ACU: SettingsPersistenceState_ACU = 'confirmed';
let latestWriteSeq_ACU = 0;
let confirmedWriteSeq_ACU = 0;
let lastFailedWriteSeq_ACU = 0;
let lastWriteAt_ACU = 0;
let confirmAfter_ACU = 0;
let resaveCount_ACU = 0;
let timeoutResaveCount_ACU = 0;
let verifyToken_ACU = 0;
let pendingWrite_ACU: SettingsWriteOptions_ACU | null = null;
let timer_ACU: ReturnType<typeof setTimeout> | null = null;
let installedSource_ACU: any = null;
let installedDoc_ACU: any = null;
let timeoutDeferredWhileHidden_ACU = false;
const listeners_ACU = new Set<(state: SettingsPersistenceState_ACU) => void>();
const writeListeners_ACU = new Set<(seq: number) => void>();

function isHostDocumentHidden_ACU(): boolean {
    try {
        return (topLevelWindow_ACU as any)?.document?.hidden === true;
    } catch {
        return false;
    }
}

function onHostVisibilityChange_ACU(): void {
    if (isHostDocumentHidden_ACU() || !pendingWrite_ACU) return;
    const now = Date.now();
    if (timeoutDeferredWhileHidden_ACU) {
        timeoutDeferredWhileHidden_ACU = false;
        try {
            pendingWrite_ACU.resave();
        } catch (error) {
            logWarn_ACU('[设置保存确认] 页面恢复可见后补发设置保存失败:', error);
            markFailed_ACU(latestWriteSeq_ACU);
            return;
        }
    }
    armTimeout_ACU(now);
}

function ensureVisibilityListener_ACU(): void {
    try {
        const doc = (topLevelWindow_ACU as any)?.document;
        if (!doc || typeof doc.addEventListener !== 'function') return;
        if (installedDoc_ACU !== doc) {
            if (installedDoc_ACU && typeof installedDoc_ACU.removeEventListener === 'function') {
                installedDoc_ACU.removeEventListener('visibilitychange', onHostVisibilityChange_ACU);
            }
            doc.addEventListener('visibilitychange', onHostVisibilityChange_ACU);
            installedDoc_ACU = doc;
        }
    } catch { /* ignore */ }
}

function setState_ACU(next: SettingsPersistenceState_ACU): void {
    if (state_ACU === next) return;
    state_ACU = next;
    for (const listener of [...listeners_ACU]) {
        try { listener(next); } catch (error) { logWarn_ACU('[设置保存确认] 状态订阅回调失败:', error); }
    }
}

function emitWrite_ACU(seq: number): void {
    for (const listener of [...writeListeners_ACU]) {
        try { listener(seq); } catch (error) { logWarn_ACU('[设置保存确认] 写入订阅回调失败:', error); }
    }
}

function clearTimer_ACU(): void {
    if (timer_ACU) clearTimeout(timer_ACU);
    timer_ACU = null;
}

function confirmPendingWrite_ACU(): void {
    verifyToken_ACU += 1;
    confirmedWriteSeq_ACU = latestWriteSeq_ACU;
    pendingWrite_ACU = null;
    timeoutDeferredWhileHidden_ACU = false;
    resaveCount_ACU = 0;
    timeoutResaveCount_ACU = 0;
    clearTimer_ACU();
    setState_ACU('confirmed');
}

function handleTimeoutAfterVerify_ACU(write: SettingsWriteOptions_ACU, seq: number, token: number, persisted: boolean): void {
    if (token !== verifyToken_ACU || pendingWrite_ACU !== write || latestWriteSeq_ACU !== seq) return;
    if (persisted) {
        confirmPendingWrite_ACU();
        return;
    }
    if (isHostDocumentHidden_ACU()) {
        timeoutDeferredWhileHidden_ACU = true;
        return;
    }
    if (timeoutResaveCount_ACU < SETTINGS_MAX_TIMEOUT_RESAVES_ACU) {
        timeoutResaveCount_ACU += 1;
        logWarn_ACU(`[设置保存确认] 暂未收到宿主确认，正在静默重试设置保存（第 ${timeoutResaveCount_ACU}/${SETTINGS_MAX_TIMEOUT_RESAVES_ACU} 次）。`);
        try {
            write.resave();
        } catch (error) {
            logError_ACU('[设置保存确认] 超时静默重试设置保存失败:', error);
            markFailed_ACU(seq);
            return;
        }
        const retryNow = Date.now();
        confirmAfter_ACU = Math.max(confirmAfter_ACU, retryNow + (write.direct ? 0 : HOST_SETTINGS_DEBOUNCE_MS_ACU));
        armTimeout_ACU(retryNow, true);
        return;
    }
    logError_ACU('[设置保存确认] 宿主未确认设置保存，配置可能未写入磁盘。');
    setState_ACU('unsaved');
}

function armTimeout_ACU(now: number, isRetry = false): void {
    clearTimer_ACU();
    const graceMs = isRetry ? SETTINGS_RETRY_CONFIRM_GRACE_MS_ACU : SETTINGS_CONFIRM_GRACE_MS_ACU;
    timer_ACU = setTimeout(() => {
        timer_ACU = null;
        const write = pendingWrite_ACU;
        if (!write) return;
        if (isHostDocumentHidden_ACU()) {
            // 浏览器后台标签页会对防抖定时器与网络请求做唤醒节流；等切回前台后再给予确认宽限期，避免刚恢复可见时闪报“未写入磁盘”。
            timeoutDeferredWhileHidden_ACU = true;
            return;
        }
        const seq = latestWriteSeq_ACU;
        const token = ++verifyToken_ACU;
        if (typeof write.verifyPersisted === 'function') {
            try {
                Promise.resolve(write.verifyPersisted()).then(
                    ok => handleTimeoutAfterVerify_ACU(write, seq, token, ok === true),
                    () => handleTimeoutAfterVerify_ACU(write, seq, token, false),
                );
            } catch {
                handleTimeoutAfterVerify_ACU(write, seq, token, false);
            }
            return;
        }
        handleTimeoutAfterVerify_ACU(write, seq, token, false);
    }, Math.max(0, confirmAfter_ACU - now) + graceMs);
}

function ensureInstalled_ACU(): boolean {
    try {
        const ctx = (topLevelWindow_ACU as any)?.SillyTavern?.getContext?.();
        const source = ctx?.eventSource;
        const eventType = ctx?.eventTypes?.SETTINGS_UPDATED ?? ctx?.event_types?.SETTINGS_UPDATED;
        if (!source || typeof source.on !== 'function' || !eventType) return false;
        if (installedSource_ACU !== source) {
            source.on(eventType, () => onSettingsUpdated_ACU());
            installedSource_ACU = source;
        }
        ensureVisibilityListener_ACU();
        return true;
    } catch {
        return false;
    }
}

/** 每次调用宿主保存后登记一次写入，返回写入序号。 */
export function noteSettingsWrite_ACU(options: SettingsWriteOptions_ACU): number {
    const seq = ++latestWriteSeq_ACU;
    verifyToken_ACU += 1;
    if (!ensureInstalled_ACU()) {
        pendingWrite_ACU = null;
        timeoutDeferredWhileHidden_ACU = false;
        clearTimer_ACU();
        if (state_ACU !== 'unsaved') setState_ACU('unconfirmable');
        emitWrite_ACU(seq);
        return seq;
    }
    const now = typeof options.startedAt === 'number' && Number.isFinite(options.startedAt) ? options.startedAt : Date.now();
    lastWriteAt_ACU = now;
    confirmAfter_ACU = now + (options.direct ? 0 : HOST_SETTINGS_DEBOUNCE_MS_ACU);
    pendingWrite_ACU = options;
    timeoutDeferredWhileHidden_ACU = false;
    resaveCount_ACU = 0;
    timeoutResaveCount_ACU = 0;
    armTimeout_ACU(now);
    if (state_ACU !== 'unsaved') setState_ACU('pending');
    emitWrite_ACU(seq);
    return seq;
}

function markFailed_ACU(seq: number): void {
    verifyToken_ACU += 1;
    lastFailedWriteSeq_ACU = seq;
    pendingWrite_ACU = null;
    timeoutDeferredWhileHidden_ACU = false;
    timeoutResaveCount_ACU = 0;
    clearTimer_ACU();
    setState_ACU('unsaved');
}

/** 宿主保存调用同步抛错，或找不到可用的保存函数。 */
export function noteSettingsWriteFailed_ACU(): number {
    const seq = ++latestWriteSeq_ACU;
    lastWriteAt_ACU = Date.now();
    markFailed_ACU(seq);
    emitWrite_ACU(seq);
    return seq;
}

/** SETTINGS_UPDATED：只有不早于 confirmAfter 的事件才确认最近一次写入。 */
export function onSettingsUpdated_ACU(now: number = Date.now()): void {
    const write = pendingWrite_ACU;
    if (!write) return;
    if (now >= confirmAfter_ACU) {
        confirmPendingWrite_ACU();
        return;
    }
    if (resaveCount_ACU >= SETTINGS_MAX_RESAVES_ACU) return;
    resaveCount_ACU += 1;
    try {
        write.resave();
    } catch (error) {
        logError_ACU('[设置保存确认] 补发设置保存失败:', error);
        markFailed_ACU(latestWriteSeq_ACU);
        return;
    }
    confirmAfter_ACU = Math.max(confirmAfter_ACU, now + (write.direct ? 0 : HOST_SETTINGS_DEBOUNCE_MS_ACU));
    armTimeout_ACU(now);
}

export function getSettingsPersistenceState_ACU(): SettingsPersistenceState_ACU {
    return state_ACU;
}

export function getSettingsPersistenceSnapshot_ACU(): SettingsPersistenceSnapshot_ACU {
    return {
        state: state_ACU,
        latestWriteSeq: latestWriteSeq_ACU,
        confirmedWriteSeq: confirmedWriteSeq_ACU,
        lastFailedWriteSeq: lastFailedWriteSeq_ACU,
        lastWriteAt: lastWriteAt_ACU,
    };
}

export function subscribeSettingsPersistence_ACU(listener: (state: SettingsPersistenceState_ACU) => void): () => void {
    listeners_ACU.add(listener);
    return () => { listeners_ACU.delete(listener); };
}

/** 每次登记写入（含同步失败）后回调，参数为写入序号。 */
export function subscribeSettingsWrites_ACU(listener: (seq: number) => void): () => void {
    writeListeners_ACU.add(listener);
    return () => { writeListeners_ACU.delete(listener); };
}

/** 测试用：重置模块级状态。 */
export function _resetSettingsSaveConfirm_ACU(): void {
    clearTimer_ACU();
    if (installedDoc_ACU && typeof installedDoc_ACU.removeEventListener === 'function') {
        try { installedDoc_ACU.removeEventListener('visibilitychange', onHostVisibilityChange_ACU); } catch { /* ignore */ }
    }
    installedDoc_ACU = null;
    timeoutDeferredWhileHidden_ACU = false;
    state_ACU = 'confirmed';
    latestWriteSeq_ACU = 0;
    confirmedWriteSeq_ACU = 0;
    lastFailedWriteSeq_ACU = 0;
    lastWriteAt_ACU = 0;
    confirmAfter_ACU = 0;
    resaveCount_ACU = 0;
    timeoutResaveCount_ACU = 0;
    verifyToken_ACU += 1;
    pendingWrite_ACU = null;
    installedSource_ACU = null;
    listeners_ACU.clear();
    writeListeners_ACU.clear();
}

