/**
 * 聊天回读校验归一化工具（纯函数，无宿主/I/O 依赖）。
 *
 * 对齐 Luker / SillyTavern 持久化转换语义：
 * - 忽略宿主落盘时自动剥离的瞬态字段（如 Luker `transforms.js` 移除的 `extra.luker_generation_id`）；
 * - 若剥离瞬态字段后 `extra` 为空对象，则视同省略 `extra`（兼容宿主删键或留空 `{}` 两种行为）；
 * - 忽略对象键顺序与 `undefined` 属性，按 JSON 序列化语义规范化数组元素与 `toJSON()`。
 */

const HOST_TRANSIENT_EXTRA_FIELDS_ACU = new Set(['luker_generation_id']);

function isPlainObject_ACU(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function canonicalizeChatValue_ACU(value: unknown, parentKey?: string): unknown {
    let current = value;
    if (current !== null && typeof current === 'object' && typeof (current as { toJSON?: unknown }).toJSON === 'function') {
        current = (current as { toJSON: () => unknown }).toJSON();
    }
    if (current === undefined) return undefined;
    if (current === null || typeof current !== 'object') return current;
    if (Array.isArray(current)) {
        return current.map(item => {
            const normalized = canonicalizeChatValue_ACU(item);
            return normalized === undefined ? null : normalized;
        });
    }
    const obj = current as Record<string, unknown>;
    const normalized: Record<string, unknown> = {};
    const keys = Object.keys(obj).sort();
    for (const key of keys) {
        if (parentKey === 'extra' && HOST_TRANSIENT_EXTRA_FIELDS_ACU.has(key)) continue;
        const propVal = canonicalizeChatValue_ACU(obj[key], key);
        if (propVal === undefined) continue;
        if (key === 'extra' && isPlainObject_ACU(propVal) && Object.keys(propVal).length === 0) continue;
        normalized[key] = propVal;
    }
    return normalized;
}

export function areChatValuesEquivalentForVerify_ACU(persisted: unknown, local: unknown, parentKey?: string): boolean {
    const left = canonicalizeChatValue_ACU(persisted, parentKey);
    const right = canonicalizeChatValue_ACU(local, parentKey);
    return JSON.stringify(left) === JSON.stringify(right);
}
