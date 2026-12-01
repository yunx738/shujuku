/**
 * data/gateways/lorecodex-gateway.ts — LoreCodex 典籍检索扩展运行时桥接网关
 *
 * 封装宿主窗口 globalThis.LoreCodexAPI 的预检索与租约清理调用：
 *   - 在剧情推进执行前触发 LoreCodex 检索，返回原作走向/设定参考 XML 文本供推进任务消费
 *   - 在剧情推进中止或未产出最终消息时清理预检索一次性租约
 *
 * 所有调用内置容错：未安装 LoreCodex、接口异常或检索失败时返回空字符串，绝不阻断数据库推进。
 */

import { topLevelWindow_ACU } from '../../shared/env';
import { logDebug_ACU, logWarn_ACU } from '../../shared/utils';

export interface LoreCodexPrePlotOptions_ACU {
  userMessage: string;
  hasExistingUserMessage?: boolean;
  signal?: AbortSignal | null;
}

function resolveLoreCodexApi_ACU(win?: any): any | null {
  try {
    const candidates = [win, topLevelWindow_ACU, typeof window !== 'undefined' ? window : null, globalThis];
    for (const candidate of candidates) {
      const api = (candidate as any)?.LoreCodexAPI;
      if (api && typeof api === 'object') return api;
    }
    return null;
  } catch {
    return null;
  }
}

export async function retrieveLoreCodexBeforePlot_ACU(
  options: LoreCodexPrePlotOptions_ACU,
  win?: any,
): Promise<string> {
  const api = resolveLoreCodexApi_ACU(win);
  if (!api || typeof api.retrieveBeforePlot !== 'function') return '';
  const userMessage = String(options?.userMessage ?? '').trim();
  if (!userMessage) return '';

  try {
    const result = await api.retrieveBeforePlot({
      userMessage,
      hasExistingUserMessage: Boolean(options?.hasExistingUserMessage),
      signal: options?.signal ?? null,
    });
    if (options?.signal?.aborted) return '';
    const promptText = typeof result?.promptText === 'string' ? result.promptText.trim() : '';
    if (promptText) {
      logDebug_ACU(`[剧情推进][LoreCodex] 已在推进前获取原作检索上下文，长度=${promptText.length}`);
    }
    return promptText;
  } catch (error) {
    if (options?.signal?.aborted) return '';
    logWarn_ACU('[剧情推进][LoreCodex] 推进前检索调用异常，忽略并继续剧情推进:', error);
    return '';
  }
}

export function clearLoreCodexPrePlotLease_ACU(win?: any): void {
  try {
    const api = resolveLoreCodexApi_ACU(win);
    if (api && typeof api.clearPrePlotLease === 'function') {
      api.clearPrePlotLease();
    }
  } catch {
    // 清理失败不影响推进收尾
  }
}
