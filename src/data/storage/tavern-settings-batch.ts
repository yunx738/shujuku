/**
 * 酒馆设置合并落盘批次状态（纯内存模块，零宿主/storage 依赖）。
 *
 * 独立成模块以避免业务编排层在单元测试 mock `tavern-storage` 时缺失新增导出。
 */

let batchDepth_ACU = 0;
let batchDirty_ACU = false;

export function isTavernSettingsPersistBatchActive_ACU(): boolean {
    return batchDepth_ACU > 0;
}

export function markTavernSettingsPersistBatchDirty_ACU(): void {
    batchDirty_ACU = true;
}

export function runWithTavernSettingsPersistBatch_ACU<T>(fn: () => T, onFlush: () => void): T {
    batchDepth_ACU += 1;
    try {
        return fn();
    } finally {
        batchDepth_ACU -= 1;
        if (batchDepth_ACU === 0 && batchDirty_ACU) {
            batchDirty_ACU = false;
            onFlush();
        }
    }
}

export function _resetTavernSettingsPersistBatch_ACU(): void {
    batchDepth_ACU = 0;
    batchDirty_ACU = false;
}
