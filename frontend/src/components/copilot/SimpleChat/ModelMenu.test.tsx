import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ModelMenu } from './ModelMenu';
import { buildModelGroups, EMPTY_MODEL_CATALOG } from '@/lib/model-catalog';
import { __resetAiSettingsCacheForTests, type ChatModelPreset } from '@/hooks/useAiSettings';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(
    new Response(JSON.stringify({ status: 'ok', pricing: {} }), { status: 200 }),
  )));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const presets: ChatModelPreset[] = [
  { id: 'a1', label: 'DeepSeek', provider: 'anthropic', model: 'model-a', endpointProfileId: 'a', contextWindow: 128000 },
  { id: 'a2', label: 'DeepSeek', provider: 'anthropic', model: 'model-b', endpointProfileId: 'a', defaultThinkingLevel: 'high' },
];
const groups = buildModelGroups(presets, EMPTY_MODEL_CATALOG);

// item105 — 两个供应商用于验证单面板下钻的切页与返回。
const twoSupplierPresets: ChatModelPreset[] = [
  ...presets,
  { id: 'b1', label: 'Other', provider: 'openai-compatible', model: 'other-1', endpointProfileId: 'b' },
];
const twoGroups = buildModelGroups(twoSupplierPresets, EMPTY_MODEL_CATALOG);

describe('ModelMenu', () => {
  it('模型段渲染上下文/默认思考元信息，点击就绪行回调', () => {
    const onPickModel = vi.fn();
    render(
      <ModelMenu
        mode="model"
        groups={groups}
        selectedGroup={groups[0]}
        activeModelId="a1"
        summary={{ level: 'ok', text: '' }}
        onClose={() => {}}
        onPickSupplier={() => {}}
        onPickModel={onPickModel}
      />
    );
    expect(screen.getByTestId('model-menu')).not.toBeNull();
    expect(screen.getByText('当前使用 · 128K 上下文')).not.toBeNull();
    expect(screen.getByText('高思考')).not.toBeNull();
    fireEvent.click(screen.getByText('model-b'));
    expect(onPickModel).toHaveBeenCalledWith(presets[1]);
  });

  it('缺密钥行禁用并显示原因；供应商无可用模型时禁用', () => {
    const lockedGroups = buildModelGroups(presets, {
      ...EMPTY_MODEL_CATALOG,
      credentialStatus: { anthropic: false },
    });
    const { rerender } = render(
      <ModelMenu
        mode="model"
        groups={lockedGroups}
        selectedGroup={lockedGroups[0]}
        activeModelId="a1"
        summary={{ level: 'ok', text: '' }}
        onClose={() => {}}
        onPickSupplier={() => {}}
        onPickModel={() => {}}
      />
    );
    const row = screen.getByText('model-a').closest('button') as HTMLButtonElement;
    expect(row.disabled).toBe(true);
    expect(screen.getAllByText('未配置密钥').length).toBe(2);

    rerender(
      <ModelMenu
        mode="supplier"
        groups={lockedGroups}
        selectedGroup={lockedGroups[0]}
        activeModelId="a1"
        summary={{ level: 'ok', text: '' }}
        onClose={() => {}}
        onPickSupplier={() => {}}
        onPickModel={() => {}}
      />
    );
    const supplier = screen.getByText('DeepSeek').closest('button') as HTMLButtonElement;
    expect(supplier.disabled).toBe(true);
    expect(screen.getByText('无可用模型')).not.toBeNull();
  });

  it('自动开关行显示解析预览并回调', () => {
    const onToggleAuto = vi.fn();
    render(
      <ModelMenu
        mode="model"
        groups={groups}
        selectedGroup={groups[0]}
        activeModelId="a1"
        summary={{ level: 'ok', text: '' }}
        autoModel
        autoPreview="model-a（工具调用能力）"
        onToggleAuto={onToggleAuto}
        onClose={() => {}}
        onPickSupplier={() => {}}
        onPickModel={() => {}}
      />
    );
    expect(screen.getByTestId('model-menu-auto').textContent).toContain('开启 · model-a');
    fireEvent.click(screen.getByTestId('model-menu-auto'));
    expect(onToggleAuto).toHaveBeenCalledTimes(1);
  });

  it('BLOCK-259 D1 — 价格来自 /api/ai/pricing，逐模型展示', async () => {
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      expect(url).toContain('/ai/pricing');
      return Promise.resolve(new Response(JSON.stringify({
        status: 'ok',
        pricing: { 'model-a': { input: 0.5, output: 8 } },
      }), { status: 200 }));
    }));
    render(
      <ModelMenu
        mode="model"
        groups={groups}
        selectedGroup={groups[0]}
        activeModelId="a1"
        summary={{ level: 'ok', text: '' }}
        onClose={() => {}}
        onPickSupplier={() => {}}
        onPickModel={() => {}}
      />
    );
    await waitFor(() => expect(screen.getByText(/¥0\.5\/¥8 每 1M/)).not.toBeNull());
    expect(screen.getByText('当前使用 · 128K 上下文 · ¥0.5/¥8 每 1M')).not.toBeNull();
  });

  it('BLOCK-259 D1 — 发现失败时「原因 + 价格」同时显示', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({
      status: 'ok',
      pricing: { 'model-a': { input: 0.5, output: 8 } },
    }), { status: 200 }))));
    const failedGroups = buildModelGroups(presets, {
      ...EMPTY_MODEL_CATALOG,
      discoveryErrors: { a: 'boom' },
    });
    render(
      <ModelMenu
        mode="model"
        groups={failedGroups}
        selectedGroup={failedGroups[0]}
        activeModelId="a1"
        summary={{ level: 'ok', text: '' }}
        onClose={() => {}}
        onPickSupplier={() => {}}
        onPickModel={() => {}}
      />
    );
    await waitFor(() => expect(screen.getByText(/加载失败.*¥0\.5\/¥8 每 1M/)).not.toBeNull());
  });

  it('加载中与零可用模型显示状态行', () => {
    const { rerender } = render(
      <ModelMenu
        mode="supplier"
        groups={[]}
        selectedGroup={undefined}
        activeModelId=""
        summary={{ level: 'loading', text: '正在加载模型目录…' }}
        onClose={() => {}}
        onPickSupplier={() => {}}
        onPickModel={() => {}}
      />
    );
    expect(screen.getByTestId('model-menu-status').textContent).toContain('正在加载');
    rerender(
      <ModelMenu
        mode="supplier"
        groups={[]}
        selectedGroup={undefined}
        activeModelId=""
        summary={{ level: 'empty', text: '没有可用模型，请先在设置中配置渠道' }}
        onClose={() => {}}
        onPickSupplier={() => {}}
        onPickModel={() => {}}
      />
    );
    expect(screen.getByTestId('model-menu-status').textContent).toContain('没有可用模型');
  });
});

// item105 HK-01 — 单面板下钻取代 UI-619 双卡 portal：
// 供应商页 →（点供应商）→ 该供应商模型页 →（返回行）→ 供应商页，始终只有一个面板。
describe('ModelMenu · item105 单面板下钻（无双卡 portal）', () => {
  it('点供应商整页切到模型页，返回行回供应商页，全程无 portal 双卡', () => {
    const onPickSupplier = vi.fn();
    const onPickModel = vi.fn();
    render(
      <ModelMenu
        mode="all"
        groups={twoGroups}
        selectedGroup={twoGroups[0]}
        activeModelId="a1"
        summary={{ level: 'ok', text: '' }}
        onClose={() => {}}
        onPickSupplier={onPickSupplier}
        onPickModel={onPickModel}
      />,
    );
    // 供应商页：供应商行可见，模型行与 portal 卡都不在场
    expect(screen.getByTestId('model-menu-suppliers')).toBeTruthy();
    expect(screen.getByTestId('model-menu-supplier-deepseek')).toBeTruthy();
    expect(screen.getByTestId('model-menu-supplier-other')).toBeTruthy();
    expect(screen.queryByTestId('model-menu-models-panel')).toBeNull();
    expect(screen.queryByText('model-a')).toBeNull();
    // 点供应商：整页切到模型列表，供应商页撤下
    fireEvent.click(screen.getByTestId('model-menu-supplier-deepseek'));
    expect(screen.queryByTestId('model-menu-suppliers')).toBeNull();
    expect(screen.getByTestId('model-menu-drill-back')).toBeTruthy();
    expect(screen.getByTestId('model-menu-models-head').textContent).toContain('DeepSeek');
    expect(screen.getByText('model-a')).toBeTruthy();
    expect(screen.getByText('model-b')).toBeTruthy();
    // 返回行：回到供应商页
    fireEvent.click(screen.getByTestId('model-menu-drill-back'));
    expect(screen.getByTestId('model-menu-suppliers')).toBeTruthy();
    expect(screen.queryByText('model-a')).toBeNull();
    // 再下钻点模型 = onPickModel（selectModel 连带切渠道默认）
    fireEvent.click(screen.getByTestId('model-menu-supplier-deepseek'));
    fireEvent.click(screen.getByText('model-b'));
    expect(onPickModel).toHaveBeenCalledWith(twoGroups[0].rows[1].preset);
    expect(onPickSupplier).not.toHaveBeenCalled();
  });

  it('模型页缺密钥行禁行 + 理由与 model 模式同源，供应商行不受影响', () => {
    const locked = buildModelGroups(twoSupplierPresets, {
      ...EMPTY_MODEL_CATALOG,
      credentialStatus: { anthropic: false },
    });
    render(
      <ModelMenu
        mode="all"
        groups={locked}
        selectedGroup={locked[0]}
        activeModelId="a1"
        summary={{ level: 'ok', text: '' }}
        onClose={() => {}}
        onPickSupplier={() => {}}
        onPickModel={() => {}}
      />,
    );
    expect(screen.getByTestId('model-menu-supplier-deepseek')).toBeTruthy();
    expect(screen.getByTestId('model-menu-supplier-other')).toBeTruthy();
    fireEvent.click(screen.getByTestId('model-menu-supplier-deepseek'));
    const row = screen.getByText('model-a').closest('button') as HTMLButtonElement;
    expect(row.disabled).toBe(true);
    expect(screen.getAllByText('未配置密钥').length).toBeGreaterThanOrEqual(2);
  });

  it('item105 HK-01 — 点齿轮才就地展开配置（hover 不触发），写回回调 + quickNotice', () => {
    const onConfig = vi.fn();
    render(
      <ModelMenu
        mode="model"
        groups={groups}
        selectedGroup={groups[0]}
        activeModelId="a1"
        summary={{ level: 'ok', text: '' }}
        onClose={() => {}}
        onPickSupplier={() => {}}
        onPickModel={() => {}}
        onModelConfigChange={onConfig}
        quickNotice={{ text: '已保存', tone: 'ok' }}
      />,
    );
    const menu = screen.getByTestId('model-menu');
    expect(screen.queryByTestId('model-row-config-a1')).toBeNull();
    // hover 不再触发配置层
    fireEvent.mouseEnter(screen.getByTestId('model-row-a1'));
    expect(screen.queryByTestId('model-row-config-a1')).toBeNull();
    // 点齿轮就地展开，配置块属于同一个面板（非 body portal）
    fireEvent.click(screen.getByTestId('model-config-toggle-a1'));
    const config = screen.getByTestId('model-row-config-a1');
    expect(menu.contains(config)).toBe(true);
    // a1 当前 128K（档位 index 2）→ 拖到 200K（index 3）才触发写回
    fireEvent.change(screen.getByTestId('model-row-context-a1'), { target: { value: '3' } });
    expect(onConfig).toHaveBeenCalledWith('a1', { contextWindow: 200000 });
    // 再次点击收起
    fireEvent.click(screen.getByTestId('model-config-toggle-a1'));
    expect(screen.queryByTestId('model-row-config-a1')).toBeNull();
    expect(screen.getByTestId('model-menu-quick-notice').textContent).toContain('已保存');
  });

  it('挂载即触发静默重拉，外部直改 ai-settings.json 后无需进设置页也能同步', async () => {
    __resetAiSettingsCacheForTests();
    const get = vi.fn().mockResolvedValue({
      model_profiles: [{
        id: 'magpie', label: 'Magpie', provider: 'openai-compatible',
        model: 'workbuddy-ai/hy4.1-flash', baseUrl: 'http://127.0.0.1:3425/v1', capabilities: ['tools'],
      }],
      model_role_bindings: { chat: 'magpie' },
    });
    (window as unknown as { petriDesktop?: unknown }).petriDesktop = { aiSettings: { get } };
    try {
      render(
        <ModelMenu
          mode="model"
          groups={groups}
          selectedGroup={groups[0]}
          activeModelId="a1"
          summary={{ level: 'ok', text: '' }}
          onClose={() => {}}
          onPickSupplier={() => {}}
          onPickModel={() => {}}
        />,
      );
      await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    } finally {
      delete (window as unknown as { petriDesktop?: unknown }).petriDesktop;
      __resetAiSettingsCacheForTests();
    }
  });
});
