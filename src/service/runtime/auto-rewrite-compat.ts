/**
 * service/runtime/auto-rewrite-compat.ts — SillyTavern-Auto-Rewrite 兼容协调服务
 *
 * 封装重写轮次检测与目标楼层现有数据库状态查询，供 presentation 层生命周期绑定使用，
 * 保持 presentation -> service -> data 的分层边界。
 */

import {
  findActiveAutoRewriteInplace_ACU,
  findActiveAutoRewriteTemporary_ACU,
  isAutoRewriteTemporaryMessage_ACU,
  readAutoRewriteInplaceTransaction_ACU,
  readAutoRewriteRevision_ACU,
  willAutoRewriteFirstPass_ACU,
  type AutoRewriteActiveInplace_ACU,
  type AutoRewriteActiveTemporary_ACU,
  type AutoRewriteInplaceMarker_ACU,
  type AutoRewriteRevisionMarker_ACU,
} from '../../data/gateways/auto-rewrite-gateway';
import { NATIVE_SWIPE_TABLE_FIELD_ACU, readIsolatedTagData_ACU } from '../../data/repositories/chat-message-data-repo';

export {
  findActiveAutoRewriteInplace_ACU,
  findActiveAutoRewriteTemporary_ACU,
  isAutoRewriteTemporaryMessage_ACU,
  readAutoRewriteInplaceTransaction_ACU,
  readAutoRewriteRevision_ACU,
  willAutoRewriteFirstPass_ACU,
  type AutoRewriteActiveInplace_ACU,
  type AutoRewriteActiveTemporary_ACU,
  type AutoRewriteInplaceMarker_ACU,
  type AutoRewriteRevisionMarker_ACU,
};

export interface ActiveAutoRewriteJob_ACU {
  id: string;
  index: number;
  mode: 'inplace' | 'fallback';
}

export function findActiveAutoRewriteJob_ACU(chat: unknown): ActiveAutoRewriteJob_ACU | null {
  const inplace = findActiveAutoRewriteInplace_ACU(chat);
  if (inplace) {
    return { id: inplace.id, index: inplace.index, mode: 'inplace' };
  }
  const temporary = findActiveAutoRewriteTemporary_ACU(chat);
  if (temporary) {
    return { id: temporary.id, index: temporary.sourceIndex, mode: 'fallback' };
  }
  return null;
}

/** 判断指定楼层是否已持有当前隔离键的表格帧或原生 Swipe 归档状态。 */
export function hasExistingReplyTableOrSwipeState_ACU(
  chat: unknown,
  index: number,
  isolationKey: string,
): boolean {
  if (!Array.isArray(chat) || !Number.isInteger(index) || index < 0 || index >= chat.length) return false;
  const message = chat[index];
  if (!message || typeof message !== 'object') return false;
  if (readIsolatedTagData_ACU(message, isolationKey)) return true;
  return Boolean((message as Record<string, any>)[NATIVE_SWIPE_TABLE_FIELD_ACU]?.[isolationKey]);
}
