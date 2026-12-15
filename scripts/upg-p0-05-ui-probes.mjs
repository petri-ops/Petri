/**
 * UPG-P0-05 主界面实机探针（Golden Path flow 收尾阶段调用；只读 DOM/样式/截图）。
 * 探针失败只记录，不影响 Golden Path allPass；供 UI 台账处置逐条判据取证。
 */
export async function runUiProbes(ctx) {
  const { evalJs, waitFor, snap, typeText, sleep, client, APP_ORIGIN } = ctx;
  const probeEntries = [];
  const probe = async (name, fn) => {
    try { probeEntries.push([name, await fn()]); } catch (error) { probeEntries.push([name, { error: String(error && error.message ? error.message : error) }]); }
  };
  const go = async (pathname, waitForSelector) => {
    await evalJs(`location.href = ${JSON.stringify(`${APP_ORIGIN}${pathname}`)}; 'go'`);
    await waitFor(async () => {
      const p = await evalJs('location.pathname').catch(() => '');
      const sel = await evalJs(`!!document.querySelector(${JSON.stringify(waitForSelector)})`).catch(() => false);
      return p === pathname && sel ? true : null;
    }, { timeoutMs: 25_000, intervalMs: 500, label: `nav:${pathname}` });
  };

  await probe('ui733_ui735_ui736_ui746_workspace', async () => JSON.parse(await evalJs(`(function(){
    var bg = function(sel){ var el=document.querySelector(sel); return el ? getComputedStyle(el).backgroundColor : null; };
    var handles = [].slice.call(document.querySelectorAll('[class*="resizeHandleV"]')).map(function(el){ var cs=getComputedStyle(el,'::after'); return { bg: cs.backgroundColor, opacity: cs.opacity, width: cs.width }; });
    var rows = [].slice.call(document.querySelectorAll('.sc-msg-assistant'));
    var lastRow = rows[rows.length-1] || null;
    var avatar = lastRow ? lastRow.querySelector('.sc-msg-avatar') : null;
    var mic = document.querySelector('[data-testid="composer-mic-toggle"]');
    var pad = document.querySelector('[data-testid="scratchpad-toggle"]');
    var order = mic && pad ? ((pad.compareDocumentPosition(mic) & Node.DOCUMENT_POSITION_FOLLOWING) ? 'mic_after_pad' : 'mic_before_pad') : 'missing';
    var lights = ['关闭窗口','最小化窗口','全屏'].map(function(label){
      var b = document.querySelector('button[aria-label="' + label + '"]');
      return { label: label, present: !!b, visible: !!(b && b.offsetParent !== null) };
    });
    return JSON.stringify({
      columns: { left: bg('[class*="leftCol"]'), center: bg('[class*="centerCol"]'), right: bg('[class*="rightCol"]') },
      handles: handles,
      avatar: avatar ? { hasSvg: !!avatar.querySelector('svg'), html: avatar.innerHTML.slice(0, 220) } : null,
      mic: mic ? { aria: mic.getAttribute('aria-label'), title: mic.getAttribute('title'), hasSvg: !!mic.querySelector('svg'), order: order } : { missing: true, order: order },
      trafficButtons: lights,
    });
  })()`)));

  await probe('ui737_prompt_enhance', async () => {
    const before = JSON.parse(await evalJs(`(function(){ var ta=document.querySelector('[data-testid="composer-input"]'); return JSON.stringify({ value: ta?ta.value:null, button: !!document.querySelector('[data-testid="prompt-enhance"]') }); })()`));
    await typeText('测试优化提示词');
    await sleep(350);
    await snap('10-prompt-enhance-inline.png');
    const after = JSON.parse(await evalJs(`(function(){
      var btn=document.querySelector('[data-testid="prompt-enhance"]'); var ta=document.querySelector('[data-testid="composer-input"]');
      var br = btn ? btn.getBoundingClientRect() : null; var tr = ta ? ta.getBoundingClientRect() : null;
      return JSON.stringify({ button: !!btn, btnRect: br ? { x: Math.round(br.x), y: Math.round(br.y), w: Math.round(br.width) } : null, taRect: tr ? { x: Math.round(tr.x), y: Math.round(tr.y), w: Math.round(tr.width) } : null });
    })()`));
    await evalJs(`(function(){ var ta=document.querySelector('[data-testid="composer-input"]'); if(!ta) return false; var setter=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set; setter.call(ta,''); ta.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
    await sleep(350);
    const cleared = await evalJs(`!!document.querySelector('[data-testid="prompt-enhance"]')`);
    return { before, after, clearedButtonPresent: cleared };
  });

  await probe('ui739_context_menu', async () => {
    const opened = await evalJs(`(function(){
      var rows=[].slice.call(document.querySelectorAll('[class*="convItem"]'));
      var row=rows.find(function(r){ return (r.textContent||'').includes('新对话') || (r.textContent||'').includes('UPG-P0-05'); }) || rows[0];
      if (!row) return 'row_missing';
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: 120, clientY: 300 }));
      return 'dispatched';
    })()`);
    await sleep(500);
    const menu = JSON.parse(await evalJs(`(function(){
      var m=document.querySelector('[role="menu"][aria-label^="会话菜单"]');
      return JSON.stringify({ present: !!m, text: m ? m.textContent : '', zIndex: m ? getComputedStyle(m).zIndex : null, inViewport: m ? (m.getBoundingClientRect().width > 0) : false });
    })()`));
    await snap('11-context-menu.png');
    const copyClicked = await evalJs(`(function(){
      var m=document.querySelector('[role="menu"][aria-label^="会话菜单"]');
      if (!m) return 'menu_missing';
      var btns=[].slice.call(m.querySelectorAll('button'));
      var b=btns.find(function(x){ return (x.textContent||'').includes('复制会话 ID'); });
      if (!b) return 'copy_button_missing';
      b.click();
      return 'clicked';
    })()`);
    await sleep(500);
    const menuAfterCopy = await evalJs(`(function(){ var m=document.querySelector('[role="menu"][aria-label^="会话菜单"]'); return m ? m.textContent : ''; })()`);
    const toolbarExport = await evalJs(`(function(){
      var all=[].slice.call(document.querySelectorAll('main button'));
      return all.filter(function(b){ var t=(b.textContent||'')+(b.getAttribute('title')||'')+(b.getAttribute('aria-label')||''); return t.includes('导出会话'); }).length;
    })()`);
    await evalJs(`(function(){ var o=document.querySelector('[aria-label="关闭会话菜单"]'); if(o) o.click(); return !!o; })()`);
    await sleep(200);
    return { opened, ...menu, copyClicked, menuAfterCopy, toolbarExportMatches: toolbarExport };
  });

  await go('/settings', '[data-testid="settings-toolbar"]');
  await snap('05-settings.png');
  await probe('ui738_settings', async () => {
    const before = JSON.parse(await evalJs(`(function(){
      var search=document.querySelector('[data-testid="settings-toolbar"] input[type="search"]');
      var back=document.querySelector('button[class*="backBtn"]');
      var handle=document.querySelector('[data-testid="settings-resize-handle"]');
      var cs=function(el,prop){ return el ? getComputedStyle(el)[prop] : null; };
      var hRect=handle ? handle.getBoundingClientRect() : null;
      var sidebar=document.querySelector('.petri-settings-sidebar');
      var bodyText = document.body.innerText || '';
      return JSON.stringify({
        hasIntentSettingsUi: /默认偏好|意图预设|生成参数意图/.test(bodyText),
        searchInput: search ? { borderTopWidth: cs(search,'borderTopWidth'), backgroundColor: cs(search,'backgroundColor') } : null,
        backBtn: back ? { borderTopWidth: cs(back,'borderTopWidth'), backgroundColor: cs(back,'backgroundColor') } : null,
        handle: handle ? { present: true, cursor: cs(handle,'cursor'), width: hRect ? Math.round(hRect.width) : null, height: hRect ? Math.round(hRect.height) : null, x: hRect ? Math.round(hRect.left + hRect.width / 2) : null, y: hRect ? Math.round(hRect.top + hRect.height / 2) : null } : { present: false },
        sidebarWidthBefore: sidebar ? Math.round(sidebar.getBoundingClientRect().width) : null,
      });
    })()`));
    let sidebarWidthAfterDrag = null;
    if (before.handle && before.handle.x != null && client) {
      try {
        const x = before.handle.x;
        const y = before.handle.y;
        await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
        await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + 60, y, button: 'left', buttons: 1 });
        await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + 60, y, button: 'left', buttons: 0, clickCount: 1 });
        await sleep(250);
        sidebarWidthAfterDrag = Number(await evalJs(`Math.round(document.querySelector('.petri-settings-sidebar').getBoundingClientRect().width)`));
      } catch (error) {
        sidebarWidthAfterDrag = `err:${error && error.message ? error.message : error}`;
      }
    }
    await snap('12-settings-resized.png');
    return { ...before, sidebarWidthAfterDrag };
  });

  await go('/knowledge', 'h1');
  await snap('06-knowledge.png');
  await probe('ui754_knowledge', async () => JSON.parse(await evalJs(`(function(){
    var h1=document.querySelector('h1');
    var emb=document.querySelector('[data-testid="knowledge-embedding-binding"]');
    var opts=emb ? emb.querySelectorAll('select option').length : 0;
    return JSON.stringify({ h1: h1 ? h1.textContent : null, embeddingPanel: !!emb, embeddingSelectOptions: opts });
  })()`)));
  await go('/extensions', 'h1');
  await snap('07-extensions.png');
  await probe('ui754_extensions', async () => JSON.parse(await evalJs(`(function(){ var h=document.querySelector('h1'); return JSON.stringify({ h1: h?h.textContent:null }); })()`)));
  await go('/review', 'h1');
  await snap('08-review.png');
  await probe('ui754_review', async () => JSON.parse(await evalJs(`(function(){ var h=document.querySelector('h1'); return JSON.stringify({ h1: h?h.textContent:null }); })()`)));
  await go('/overview', 'main');
  await snap('09-overview.png');
  return Object.fromEntries(probeEntries);
}
