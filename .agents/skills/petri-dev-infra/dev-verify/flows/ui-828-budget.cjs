'use strict';
const fs = require('node:fs');
const path = require('node:path');
const lib = require('../lib.cjs');
const evidenceDir = path.join(lib.findRepoRoot(__dirname), 'acceptance', 'c57-ui-craft');
const button = 'document.querySelector(".sc-context-budget-btn")';
const panel = 'document.getElementById(' + button + '.getAttribute("aria-controls"))';

module.exports = {
  id: 'ui-828-budget',
  description: '上下文用量键盘回位、静态终态和局部截图',
  evidenceDir,
  async run({ assert }) {
    const client = await lib.connectTestTarget();
    const read = (expr) => lib.evalJs(client, expr, 6000);
    const original = await read('JSON.stringify(document.documentElement.dataset)');
    const key = async (key, code) => {
      for (const type of ['keyDown', 'keyUp']) {
        await client.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, text: code === 13 && type === 'keyDown' ? '\r' : '' });
      }
    };
    try {
      fs.mkdirSync(evidenceDir, { recursive: true });
      for (const [theme, motion] of [['light', 'full'], ['dark', 'reduced'], ['light', 'system']]) {
        await client.send('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-reduced-motion', value: motion === 'system' ? 'reduce' : 'no-preference' }],
        });
        await read(`document.documentElement.dataset.theme='${theme}';
          document.documentElement.dataset.motion='${motion}'; ${button}.focus()`);
        await key('Enter', 13);
        await new Promise(resolve => setTimeout(resolve, 750));
        const result = await read(`(() => {
          const p = ${panel}, rect = p.getBoundingClientRect(), style = getComputedStyle(p);
          return { focused: p === document.activeElement, name: style.animationName,
            ring: getComputedStyle(${button}.querySelector('circle:last-child')).transitionProperty,
            shown: style.opacity === '1' && rect.y >= 0 && rect.right <= innerWidth && rect.x >= 0,
            clip: {x:rect.x-6, y:rect.y-6, width:rect.width+12, height:rect.height+12, scale:1} };
        })()`);
        assert(motion + '_focus', result.focused && result.shown, JSON.stringify(result));
        assert(motion + '_motion', motion === 'full' ? result.name !== 'none'
          : result.name === 'none' && result.ring === 'none', JSON.stringify(result));
        const { cssVisualViewport } = await client.send('Page.getLayoutMetrics');
        const zoom = cssVisualViewport.zoom || 1;
        const { x, y, width, height } = result.clip;
        const shot = await client.send('Page.captureScreenshot', {
          format: 'png', fromSurface: true, clip: { x: x * zoom, y: y * zoom, width: width * zoom, height: height * zoom, scale: 1 },
        }, { timeoutMs: 10000 });
        fs.writeFileSync(path.join(evidenceDir, motion + '.png'), Buffer.from(shot.data, 'base64'));
        await key('Escape', 27);
        assert(motion + '_return', await read(`document.activeElement === ${button} && !${panel}`), 'Escape');
      }
    } finally {
      await client.send('Emulation.setEmulatedMedia', { features: [] });
      await read(`(() => {
        const old = ${original}, data = document.documentElement.dataset;
        for (const k of ['theme','motion']) {
          if (k in old) data[k] = old[k]; else delete data[k];
        }
      })()`);
      client.socket.close();
    }
  },
};
