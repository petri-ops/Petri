'use strict';

// 离屏测试实例，目标是 Petri 自身项目。只打开并关闭本次预览的 README。
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../lib.cjs');
const evidenceDir = path.join(lib.findRepoRoot(__dirname), 'acceptance', 'ui-820-file-panel-2026-12-26', 'r3');
const route = '/project/p_mwo92wsv_x90e';

module.exports = {
  id: 'ui-820-file-panel',
  description: '文件树类型图标、全宽、预览分栏与关闭恢复',
  evidenceDir,
  async run({ assert }) {
    const client = await lib.connectTestTarget();
    const evaluate = (js) => lib.evalJs(client, js, 8000);
    const wait = async (condition) => {
      const end = Date.now() + 10000;
      do {
        if (await evaluate(condition)) return;
        await new Promise((resolve) => setTimeout(resolve, 120));
      } while (Date.now() < end);
      throw new Error('未就绪 ' + condition);
    };
    const panel = 'document.querySelector(\'[class*="workspaceFilesMain"]\')';
    const readme = 'document.querySelector(\'[data-tree-path="README.md"]\')';
    const close = 'document.querySelector(\'[aria-label="关闭当前文件"]\')';
    // DOM 坐标以 CSS px 计，CDP 截图与模拟窗口尺寸以 Electron DIP 计。
    const { cssVisualViewport } = await client.send('Page.getLayoutMetrics');
    const zoom = cssVisualViewport.zoom || 1;
    const original = await evaluate('document.documentElement.dataset.theme');
    let opened = false;
    async function inspect(name, split) {
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
      const state = await evaluate(`(() => {
        const main = ${panel}, tree = main.querySelector('aside');
        const host = main.closest('[class*="rightCol"]').getBoundingClientRect();
        const box = main.getBoundingClientRect(), list = tree.getBoundingClientRect();
        const icons = [...tree.querySelectorAll('[data-kind] svg')];
        const kinds = ['folder','markdown','config','javascript','generic'];
        const shapes = kinds.map(k => tree.querySelector('[data-kind="'+k+'"] svg')?.innerHTML);
        return {
          host:host.width, width:list.width, preview:main.firstElementChild.getBoundingClientRect().width,
          fits: list.x >= host.x - 1 && list.right <= host.right + 1 && list.width > 0 && main.scrollWidth <= main.clientWidth + 1,
          resizer: !!tree.querySelector('[title="拖拽调整文件树宽度"]'),
          distinct:shapes.every(Boolean) && new Set(shapes).size === kinds.length,
          rows:tree.querySelectorAll('[data-tree-path]').length, icons:icons.length,
          visible:icons.every(i=>i.getBoundingClientRect().width >= 15 && getComputedStyle(i).visibility === 'visible'),
          clip:{x:box.x*${zoom},y:box.y*${zoom},width:box.width*${zoom},height:box.height*${zoom},scale:1}
        };
      })()`);
      assert(name + '_layout', state.fits && state.resizer === split &&
        (split ? state.preview > 0 && state.width < state.host : state.preview < 1 && Math.abs(state.width-state.host) < 1), JSON.stringify(state));
      assert(name + '_icons', state.distinct && state.visible && state.icons === state.rows, JSON.stringify(state));
      const image = await Promise.race([
        client.send('Page.captureScreenshot', { format:'png', fromSurface:true, clip:state.clip }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('screenshot_unavailable')), 8000)),
      ]);
      fs.mkdirSync(evidenceDir, { recursive: true });
      fs.writeFileSync(path.join(evidenceDir, name + '.png'), Buffer.from(image.data, 'base64'));
    }
    try {
      if (await evaluate('location.pathname') !== route) {
        await evaluate(`history.pushState({}, '', '${route}?test=1'); dispatchEvent(new PopStateEvent('popstate'))`);
      }
      await wait('!!' + readme);
      await evaluate(`${readme}.closest('aside').firstElementChild.scrollTop = 0`);
      if (await evaluate('!!' + close)) throw new Error('测试实例已有文件打开，保留原有预览');
      for (const theme of ['light', 'dark']) {
        await evaluate(`document.documentElement.dataset.theme = '${theme}'`);
        await wait(`document.documentElement.dataset.theme === '${theme}' && ${panel}.clientWidth > 0`);
        await inspect('icons-' + theme, false);
      }
      await evaluate(readme + '.click()');
      opened = true;
      await wait(readme + '.getAttribute("aria-selected") === "true" && !!' + close);
      const matches = await evaluate(`(() => {
        const tab = document.querySelector('[data-file-tab-path="README.md"]');
        const icon = tab?.querySelector('[data-kind] svg');
        return !!icon && icon.innerHTML === ${readme}.querySelector('[data-kind] svg').innerHTML
          && tab.getBoundingClientRect().right <= tab.parentElement.getBoundingClientRect().right + 1;
      })()`);
      assert('tab_matches_tree', matches, '标签图标与文件树一致，关闭按钮在分栏内');
      await inspect('icons-preview', true);
      await evaluate(close + '.click()');
      opened = false;
      await wait('!' + close + ' && ' + panel + '.firstElementChild.clientWidth === 0');
      assert('full_width_restored', true, '关闭 README 后预览宽度归零');
      await client.send('Emulation.setDeviceMetricsOverride', {width:Math.floor(900 * zoom),height:Math.floor(650 * zoom),deviceScaleFactor:2,mobile:false});
      await wait('innerWidth <= 900 && ' + panel + '.clientWidth > 0');
      await evaluate(readme + '.scrollIntoView({block:"center"})');
      await wait(readme + '.getBoundingClientRect().bottom <= innerHeight');
      await inspect('icons-narrow', false);
    } finally {
      if (opened) await evaluate(`if (${readme}?.getAttribute("aria-selected") === "true") ${close}?.click()`);
      await client.send('Emulation.clearDeviceMetricsOverride');
      await evaluate(original ? 'document.documentElement.dataset.theme = ' + JSON.stringify(original) : 'delete document.documentElement.dataset.theme');
      client.socket.close();
    }
  },
};
