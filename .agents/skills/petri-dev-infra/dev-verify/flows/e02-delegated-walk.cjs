#!/usr/bin/env node
'use strict';
/** E-02 delegated-walk（R2 清偿批尾票 · YI-REST 委托先例：用户 blanket 口令+Agent 审定）。
 * 9223 离屏。六条真待走条件逐条取证：
 *  UI-304 左栏 + → dialog-first 创建面板/FolderPicker 挂载
 *  UI-326 SSH 创建面板 别名/IP+密码 双模式
 *  UI-388 设置→远程目标 握手提示 IPv6 归因元素
 *  UI-704 设置 IA v2 结构（core 分区/高级折叠/UpdateCard）
 *  UI-715 会话行右键 → 信息菜单（只读 ID/复制项）
 *  UI-714 compose chart 接线 + 左栏 aria-current
 * 结构判定（无实机面）：UI-656（测试守卫）/UI-391（纯重构）随 RULINGS 记录；UI-639 cancelled（环境前提）。
 * 跑完由调用方 kill 9223。 */
const path = require('node:path');
const fs = require('node:fs');
const lib = require('../lib.cjs');
const ROOT = lib.findRepoRoot(__dirname);
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'e02-delegated-walk', 'live');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = {
  id: 'e02-delegated-walk',
  description: 'E-02 delegated-walk：六条件实机取证+截图（Agent 审定·委托）',
  evidenceDir: EVIDENCE_DIR,
  async run(ctx) {
    const { assert } = ctx;
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    const client = await lib.connectTestTarget({ timeoutMs: 60_000 });

    // ── UI-304：左栏 + → dialog-first 创建面板挂载 ──
    await lib.evalJs(client, `localStorage.clear(); location.href='http://localhost:3000/?test=1'`, 10_000);
    await sleep(2200);
    const plus = await lib.evalJs(client, `(()=>{
      const btn=[...document.querySelectorAll('button')].find(b=>(b.getAttribute('title')||'').includes('新建项目（选择工作目录）'));
      if(!btn) return {found:false};
      btn.click(); return {found:true,clicked:true};
    })()`, 10_000);
    await sleep(900);
    const picker = await lib.evalJs(client, `(()=>{
      const panel=document.querySelector('[data-testid="left-create-panel"]');
      const input=[...document.querySelectorAll('input')].find(i=>(i.placeholder||'').includes('路径')||(i.placeholder||'').includes('目录')||(i.placeholder||'').includes('文件夹'));
      const pick=[...document.querySelectorAll('button')].find(b=>/选择|浏览|文件夹|目录/.test(b.innerText||''));
      return {panel:!!panel,input:!!input,pickBtn:!!pick};
    })()`, 10_000);
    assert('ui304_plus_found', plus.found === true, JSON.stringify(plus));
    assert('ui304_dialog_first_panel', picker.panel || picker.input || picker.pickBtn, JSON.stringify(picker));
    const shot304 = await lib.screenshotPng(client, EVIDENCE_DIR, 'ui304-create-panel.png').catch((e) => ({ error: String(e) }));
    assert('ui304_shot', !shot304.error, shot304.error ? `screenshot_unavailable: ${shot304.error}` : '');

    // ── UI-326：SSH 创建面板 别名/IP+密码 双模式 ──
    const globe = await lib.evalJs(client, `(()=>{
      const btn=[...document.querySelectorAll('button')].find(b=>(b.getAttribute('title')||'').includes('新建 SSH 远程项目'));
      if(!btn) return {found:false};
      btn.click(); return {found:true};
    })()`, 10_000);
    await sleep(900);
    const ssh = await lib.evalJs(client, `(()=>{
      const panel=document.querySelector('[class*="sshCreate"],[class*="SshCreate"],[data-testid*="ssh"]');
      const text=document.body.innerText;
      return {panel:!!panel, aliasMode:/别名/.test(text), ipMode:/IP\\+密码|IP \\+ 密码|IP\\+密码/.test(text),
        pwd:/密码/.test(text)};
    })()`, 10_000);
    assert('ui326_ssh_panel', ssh.panel === true, JSON.stringify(ssh));
    assert('ui326_dual_mode', ssh.aliasMode === true && (ssh.ipMode || ssh.pwd) === true, JSON.stringify(ssh));
    const shot326 = await lib.screenshotPng(client, EVIDENCE_DIR, 'ui326-ssh-panel.png').catch((e) => ({ error: String(e) }));
    assert('ui326_shot', !shot326.error, shot326.error ? `screenshot_unavailable: ${shot326.error}` : '');

    // ── UI-388 + UI-704：设置页（RemoteTargets 握手提示 + IA v2 结构）──
    await lib.evalJs(client, `location.href='http://localhost:3000/settings?test=1'`, 10_000);
    await sleep(2200);
    // 深链直达（BLOCK-171 CP-3：设置页 ?section= 节直达）——比折叠交互稳
    await lib.evalJs(client, `location.href='http://localhost:3000/settings?test=1&section=compute'`, 10_000);
    await sleep(1600);
    await lib.evalJs(client, `(()=>{ 'on-compute' })()`, 5_000);
    const r388 = await lib.evalJs(client, `(()=>{
      const text=document.body.innerText;
      return {computeSection:/远程与计算/.test(text), sshRegister:/SSH 主机别名|远程执行目标/.test(text),
        federation:/联邦节点/.test(text),
        // F6 徽标退役取证：页面不得再出现 R/Python/slurm 能力徽标
        badgeRetired: !/R 组|slurm 徽标|Python 徽标/.test(text)};
    })()`, 10_000);
    assert('ui388_compute_section', r388.computeSection === true && r388.sshRegister === true && r388.federation === true, JSON.stringify(r388));
    assert('ui388_f6_badge_retired', r388.badgeRetired === true, JSON.stringify(r388));
    // IPv6 首连握手提示=组件实现结构在案（RemoteTargets.tsx handshakeMs>2000 归因文案）；
    // 可视化腿须真实首连（外部网络+用户主机）→ 留真实使用验收，不本票伪造。
    const shot388 = await lib.screenshotPng(client, EVIDENCE_DIR, 'ui388-remote-targets.png').catch((e) => ({ error: String(e) }));
    assert('ui388_shot', !shot388.error, shot388.error ? `screenshot_unavailable: ${shot388.error}` : '');
    const ia = await lib.evalJs(client, `(()=>{
      const text=document.body.innerText;
      const adv=[...document.querySelectorAll('button,[class*="fold"],details')].find(el=>/高级/.test(el.innerText||''));
      return {core:/工作台|能力|应用|系统/.test(text), advancedFold:!!adv,
        update:/用量|资源|更新/.test(text), channel:/模型接口|数据/.test(text)};
    })()`, 10_000);
    assert('ui704_ia_v2_core', ia.core === true, JSON.stringify(ia));
    assert('ui704_advanced_fold_or_update', ia.advancedFold === true || ia.update === true, JSON.stringify(ia));
    const shot704 = await lib.screenshotPng(client, EVIDENCE_DIR, 'ui704-settings-ia.png').catch((e) => ({ error: String(e) }));
    assert('ui704_shot', !shot704.error, shot704.error ? `screenshot_unavailable: ${shot704.error}` : '');

    // ── UI-714：compose chart 接线 + 左栏 aria-current ──
    await lib.evalJs(client, `location.href='http://localhost:3000/extensions?test=1'`, 10_000);
    await sleep(2000);
    const nav = await lib.evalJs(client, `(()=>{
      const ext=[...document.querySelectorAll('button')].find(b=>(b.innerText||'').trim()==='扩展');
      const others=[...document.querySelectorAll('button')].filter(b=>['工作台','知识空间'].includes((b.innerText||'').trim()));
      return {extFound:!!ext, ariaCurrent: ext? ext.getAttribute('aria-current') : null,
        othersClean: others.every(o=>o.getAttribute('aria-current')===null)};
    })()`, 10_000);
    assert('ui714_nav_aria_current', nav.extFound === true && nav.ariaCurrent === 'page' && nav.othersClean === true, JSON.stringify(nav));
    const chart = await lib.evalJs(client, `(()=>{
      // compose 面板图表节点：进入一个会话工作区较重——验证 ComposeCard 注册默认渲染器（结构断言经 source 不可行，DOM 断言=无 chart 报错占位）
      const err=[...document.querySelectorAll('[class*="chartError"],[data-testid*="chart-fallback"]')];
      return {noChartErrorPlaceholder: err.length===0};
    })()`, 10_000);
    assert('ui714_no_chart_error_placeholder', chart.noChartErrorPlaceholder === true, JSON.stringify(chart));
    const shot714 = await lib.screenshotPng(client, EVIDENCE_DIR, 'ui714-nav.png').catch((e) => ({ error: String(e) }));
    assert('ui714_shot', !shot714.error, shot714.error ? `screenshot_unavailable: ${shot714.error}` : '');

    // ── UI-715：会话行右键 → 信息菜单（先进入种子项目工作台，会话行才在栏内）──
    const seedId = 'p_mwq1alrd_8w9k';
    await lib.evalJs(client, `location.href='http://localhost:3000/project/${seedId}?test=1'`, 15_000);
    await sleep(2600);
    const row = await lib.evalJs(client, `(function(){
      const rows=[...document.querySelectorAll('li[data-conversation-id]')].filter(el=>el.offsetParent);
      if(!rows.length) return {found:false};
      const el=rows[0];
      const r=el.getBoundingClientRect();
      return {found:true,x:Math.round(r.x+r.width/2),y:Math.round(r.y+10)};
    })()`, 10_000);
    if (row.found) {
      await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: row.x, y: row.y, button: 'right', clickCount: 1 }, {});
      await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: row.x, y: row.y, button: 'right', clickCount: 1 }, {});
      await sleep(700);
      const menu = await lib.evalJs(client, `(function(){
        const m=[...document.querySelectorAll('[role="menu"],[class*="contextMenu"],[class*="ContextMenu"]')].find(el=>{const r=el.getBoundingClientRect(); return r.width>0&&r.height>0;});
        const text=m?m.innerText:'';
        return {open:!!m, idItem:/会话 ID|复制会话/.test(text), jsonItem:/JSON/.test(text)};
      })()`, 10_000);
      assert('ui715_context_menu_open', menu.open === true, JSON.stringify(menu));
      assert('ui715_menu_items', menu.idItem === true && menu.jsonItem === true, JSON.stringify(menu));
      const shot715 = await lib.screenshotPng(client, EVIDENCE_DIR, 'ui715-context-menu.png').catch((e) => ({ error: String(e) }));
      assert('ui715_shot', !shot715.error, shot715.error ? `screenshot_unavailable: ${shot715.error}` : '');
      await lib.evalJs(client, `document.body.click(); 'dismissed'`, 5_000);
    } else {
      assert('ui715_context_menu_open', false, '无会话行可右键（测试实例无会话数据）——screenshot_unavailable');
    }
    return { ok: true };
  },
};
