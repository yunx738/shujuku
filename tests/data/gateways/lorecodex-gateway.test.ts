import { describe, it, expect, vi } from 'vitest';
import {
  clearLoreCodexPrePlotLease_ACU,
  retrieveLoreCodexBeforePlot_ACU,
} from '../../../src/data/gateways/lorecodex-gateway';

describe('lorecodex-gateway', () => {
  it('未安装 LoreCodexAPI 时安全返回空字符串', async () => {
    const res = await retrieveLoreCodexBeforePlot_ACU({ userMessage: '测试输入' }, {});
    expect(res).toBe('');
    expect(() => clearLoreCodexPrePlotLease_ACU({})).not.toThrow();
  });

  it('调用宿主窗口 LoreCodexAPI.retrieveBeforePlot 并返回原作上下文', async () => {
    const retrieveBeforePlot = vi.fn(async () => ({
      ok: true,
      skip: false,
      promptText: '<lore_source_reference>\n原作走向\n</lore_source_reference>',
    }));
    const clearPrePlotLease = vi.fn();
    const fakeWin = { LoreCodexAPI: { retrieveBeforePlot, clearPrePlotLease } };
    const ctrl = new AbortController();

    const text = await retrieveLoreCodexBeforePlot_ACU({
      userMessage: '前往老钟表行',
      hasExistingUserMessage: false,
      signal: ctrl.signal,
    }, fakeWin);

    expect(retrieveBeforePlot).toHaveBeenCalledWith({
      userMessage: '前往老钟表行',
      hasExistingUserMessage: false,
      signal: ctrl.signal,
    });
    expect(text).toBe('<lore_source_reference>\n原作走向\n</lore_source_reference>');

    clearLoreCodexPrePlotLease_ACU(fakeWin);
    expect(clearPrePlotLease).toHaveBeenCalledTimes(1);
  });

  it('LoreCodex 检索抛错时降级为空字符串且不中断剧情推进', async () => {
    const fakeWin = {
      LoreCodexAPI: {
        retrieveBeforePlot: vi.fn(async () => {
          throw new Error('network error');
        }),
      },
    };
    const text = await retrieveLoreCodexBeforePlot_ACU({ userMessage: '前往老钟表行' }, fakeWin);
    expect(text).toBe('');
  });
});
