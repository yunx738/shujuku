import { DEFAULT_ISOLATION_SLOT_ACU, STORAGE_KEY_PROFILE_PREFIX_ACU, getProfileSettingsKey_ACU, getProfileTemplateKey_ACU } from './data-constants';

// 切换仅在重新加载页面后生效。当前文档的在途操作始终使用同一档位。
const selectionKey = STORAGE_KEY_PROFILE_PREFIX_ACU + ':selected';
let selectedCode: string | undefined;

export function getSelectedProfileCode_ACU(): string {
    return selectedCode ?? '';
}

export function loadProfileSelection_ACU(store: Pick<Storage, 'getItem'>): string {
    if (selectedCode !== undefined) return selectedCode;
    const code = typeof sessionStorage === 'undefined' ? '' : sessionStorage.getItem(selectionKey);
    selectedCode = code && code !== DEFAULT_ISOLATION_SLOT_ACU &&
        (store.getItem(getProfileSettingsKey_ACU(code)) !== null ||
         store.getItem(getProfileTemplateKey_ACU(code)) !== null) ? code : '';
    return selectedCode;
}

export function selectProfileForReload_ACU(code: string): void {
    sessionStorage.setItem(selectionKey, code);
}
