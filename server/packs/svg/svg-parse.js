// SVG parse/escape helpers — extracted from svg-ops.js (2026-12-22 LARGE-FILE-OPT wave-2)
'use strict';

/**
 * helpers/svg-ops.js — BLOCK-342 W1：SVG 编辑引擎核心（纯算法，零新依赖，仅 node:crypto）。
 *
 * 设计：SVG 文件是单真值。引擎对 SVG 原始文本做「定位 → 只改目标字节区间」的 span 改写，
 * 不做解析 → 重序列化整份文档。两条硬不变量：
 *   1) 零操作零 diff：applyOps(text, []) 返回与输入字节完全相同的 text；
 *   2) 局部性：任一操作只改目标元素对应字节区间，区间外逐字节相同。
 * 不认识的东西一律原样保留：XML 声明 / DOCTYPE / 注释 / CDATA / PI / 实体引用（不解码
 * 不重编码）/ 命名空间前缀 / 属性顺序 / 引号风格 / 空白 / 自闭合写法 / 前导 BOM。
 * 所有偏移均为 JS 字符串下标（UTF-16 码元），text.slice(start, end) 即字节区间语义。
 * attr.value 保存原始源码文本（实体原样，如 `&amp;` 保持 `&amp;`）。
 */

const { createHash } = require('node:crypto');

/** 白名单操作（冻结）。 */
const OPS = Object.freeze(['set_attr', 'remove_attr', 'set_style', 'set_text', 'insert', 'remove', 'move']);

/** insert markup 禁用标签（大小写不敏感比对）。 */
const FORBIDDEN_TAGS = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed']);
/** raw-text 元素：内部内容不按标签语法解析（CSS/JS 里的 `<` 不得打断解析）。 */
const RAW_TEXT_TAGS = new Set(['script', 'style']);
/** 危险 href 前缀（值去空白 + 小写后比对）。 */
const DANGEROUS_HREF_RE = /^(?:javascript|vbscript):|^data:text\/html/;

// ———— 词法正则（sticky：从指定下标起匹配，避免切片拷贝） ————
const TAG_NAME_RE = /<([A-Za-z_:][A-Za-z0-9_:.-]*)/y;
const ATTR_NAME_RE = /[^\s=/>]+/y;
const UNQUOTED_VALUE_RE = /[^\s>]*/y;
const WS_RE = /\s/;

function isWs(ch) {
  return WS_RE.test(ch);
}

/** 统一错误构造：code + 上下文字段。 */
function svgErr(code, message, extra) {
  const err = new Error(message);
  err.code = code;
  if (extra) Object.assign(err, extra);
  return err;
}

/** sha256 hex（字符串按 UTF-8 编码）。 */
function sha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex');
}

// ———— 解析 ————

/**
 * 解析 SVG 原始文本为 span 索引。
 * @returns {{root: object, byId: Map<string, object>, elements: object[]}}
 *   node = { tag, attrs, start, end, openTagEnd, closeTagStart, selfClosing,
 *            children, parent, textOnly, index, text? }；只有元素进入 children，
 *   文本/注释/CDATA/PI 被跳过但区间被正确跨过；textOnly 元素附带 ≤80 字符内部原文节选 text。
 */
function parseSvg(text) {
  const src = String(text);
  const n = src.length;
  const elements = [];
  const byId = new Map();
  const stack = [];
  let root = null;
  let i = 0;

  const fail = (msg, at = i) => {
    throw svgErr('svg_parse_error', `svg 解析失败：${msg}（位置 ${at}）`, { position: at });
  };

  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) break;
    i = lt;

    if (src.startsWith('<!--', i)) {
      // 注释：内部 < > 不参与标签语法
      const end = src.indexOf('-->', i + 4);
      if (end < 0) fail('注释未闭合');
      i = end + 3;
    } else if (src.startsWith('<![CDATA[', i)) {
      const end = src.indexOf(']]>', i + 9);
      if (end < 0) fail('CDATA 段未闭合');
      i = end + 3;
    } else if (src.startsWith('<!', i)) {
      // DOCTYPE / 其他声明：容忍内部子集 [ ... ] 与引号内的 '>'
      let j = i + 2;
      let depth = 0;
      for (; j < n; j += 1) {
        const ch = src[j];
        if (ch === '"' || ch === "'") {
          const q = src.indexOf(ch, j + 1);
          if (q < 0) fail('声明内引号未闭合', j);
          j = q;
        } else if (ch === '[') depth += 1;
        else if (ch === ']') depth = Math.max(0, depth - 1);
        else if (ch === '>' && depth === 0) break;
      }
      if (j >= n) fail('DOCTYPE/声明未闭合', i);
      i = j + 1;
    } else if (src.startsWith('<?', i)) {
      // 处理指令（XML 声明 / xml-stylesheet 等）
      const end = src.indexOf('?>', i + 2);
      if (end < 0) fail('处理指令未闭合');
      i = end + 2;
    } else if (src.startsWith('</', i)) {
      const gt = src.indexOf('>', i + 2);
      if (gt < 0) fail('闭合标签缺少 >');
      const tag = src.slice(i + 2, gt).trim();
      const top = stack[stack.length - 1];
      if (!top) fail(`闭合标签 </${tag}> 没有对应开标签`);
      if (top.tag !== tag) fail(`闭合标签 </${tag}> 与开标签 <${top.tag}> 不匹配`, i);
      top.closeTagStart = i;
      top.end = gt + 1;
      if (top.children.length === 0) top.text = src.slice(top.openTagEnd, i).trim().slice(0, 80);
      stack.pop();
      i = gt + 1;
    } else {
      // 开标签
      TAG_NAME_RE.lastIndex = i;
      const m = TAG_NAME_RE.exec(src);
      if (!m) fail('< 后不是合法标签名（应为字母/下划线/冒号）');
      const parent = stack.length ? stack[stack.length - 1] : null;
      const childIndex = parent ? parent.children.length : 0;
      const node = {
        tag: m[1],
        attrs: [],
        start: i,
        end: -1,
        openTagEnd: -1,
        closeTagStart: -1,
        selfClosing: false,
        children: [],
        parent,
        textOnly: true,
        index: childIndex,
        path: parent ? parent.path.concat(childIndex) : [],
      };
      if (parent) {
        parent.children.push(node);
        parent.textOnly = false; // 有子元素 ⇒ 不再是纯文本容器（set_text 必须拒绝，不得静默吞结构）
      } else if (!root) root = node;
      elements.push(node);

      let j = i + m[0].length;
      for (;;) {
        while (j < n && isWs(src[j])) j += 1;
        if (j >= n) fail(`标签 <${node.tag}> 未闭合`, node.start);
        if (src[j] === '>') {
          node.openTagEnd = j + 1;
          break;
        }
        if (src[j] === '/') {
          // 自闭合（容忍 `<br / >` 写法）
          let k = j + 1;
          while (k < n && isWs(src[k])) k += 1;
          if (src[k] !== '>') fail(`标签 <${node.tag}> 自闭合斜杠后缺少 >`, j);
          node.selfClosing = true;
          node.openTagEnd = k + 1;
          break;
        }
        ATTR_NAME_RE.lastIndex = j;
        const am = ATTR_NAME_RE.exec(src);
        if (!am || !/^[A-Za-z_:]/.test(am[0])) fail(`标签 <${node.tag}> 属性名非法`, j);
        const name = am[0];
        const nameEnd = j + name.length;
        let k = nameEnd;
        while (k < n && isWs(src[k])) k += 1;
        let attr;
        if (src[k] === '=') {
          k += 1;
          while (k < n && isWs(src[k])) k += 1;
          if (k >= n) fail(`属性 ${name} 值未闭合`, j);
          const q = src[k];
          if (q === '"' || q === "'") {
            const qEnd = src.indexOf(q, k + 1);
            if (qEnd < 0) fail(`属性 ${name} 值引号未闭合`, k);
            attr = { name, value: src.slice(k + 1, qEnd), start: j, end: qEnd + 1, valueStart: k + 1, valueEnd: qEnd, quote: q };
            k = qEnd + 1;
          } else {
            // 无引号值（容错）；`<path d=M0/>` 尾部 `/` 归还为自闭合标记
            UNQUOTED_VALUE_RE.lastIndex = k;
            let v = UNQUOTED_VALUE_RE.exec(src)[0];
            if (v.endsWith('/') && src[k + v.length] === '>') {
              v = v.slice(0, -1);
              node.selfClosing = true;
              node.openTagEnd = k + v.length + 2;
            }
            attr = { name, value: v, start: j, end: k + v.length, valueStart: k, valueEnd: k + v.length, quote: '' };
            k += v.length + (node.selfClosing ? 1 : 0);
          }
        } else {
          // 布尔属性（容错，无值）
          attr = { name, value: '', start: j, end: nameEnd, valueStart: nameEnd, valueEnd: nameEnd, quote: '' };
        }
        node.attrs.push(attr);
        if (node.selfClosing) break;
        j = k;
      }

      const idAttr = node.attrs.find(a => a.name === 'id');
      if (idAttr && idAttr.value) {
        node.id = idAttr.value; // 便捷字段（describeElement/工具层/前端共用）
        if (!byId.has(idAttr.value)) byId.set(idAttr.value, node);
      }
      if (node.selfClosing) {
        node.closeTagStart = node.openTagEnd;
        node.end = node.openTagEnd;
      } else if (RAW_TEXT_TAGS.has(node.tag.toLowerCase())) {
        // raw text：内部原样跨过（不解析 `<`），按最近闭合标签收尾
        const closeAt = src.toLowerCase().indexOf(`</${node.tag.toLowerCase()}`, node.openTagEnd);
        if (closeAt < 0) fail(`标签 <${node.tag}> 未闭合`, node.start);
        const gt = src.indexOf('>', closeAt);
        if (gt < 0) fail(`闭合标签 </${node.tag}> 缺少 >`, closeAt);
        node.text = src.slice(node.openTagEnd, closeAt).trim().slice(0, 80);
        node.closeTagStart = closeAt;
        node.end = gt + 1;
        i = gt + 1;
        continue;
      } else {
        stack.push(node);
      }
      i = node.openTagEnd;
    }
  }

  if (stack.length > 0) {
    const top = stack[stack.length - 1];
    fail(`标签 <${top.tag}> 未闭合`, top.start);
  }
  if (!root) fail('未找到顶层元素', 0);

  return { root, byId, elements };
}

/** node 在父元素子节点中的序号路径（root 为 []）。 */
function pathOf(node) {
  const out = [];
  let cur = node;
  while (cur && cur.parent) {
    out.unshift(cur.index);
    cur = cur.parent;
  }
  return out;
}

function resolveByPath(tree, path) {
  let node = tree.root;
  for (const step of path) {
    node = node && node.children[step];
    if (!node) return null;
  }
  return node;
}

// ———— 目标解析 ————

/**
 * 解析 target：{ id } / { path: number[] }，可附 { tag } 校验。
 * 错误码：svg_target_invalid / svg_target_not_found / svg_target_tag_mismatch。
 */
function resolveTarget(tree, target) {
  if (!target || typeof target !== 'object' || Array.isArray(target)) {
    throw svgErr('svg_target_invalid', 'target 必须是 { id } 或 { path } 形态对象');
  }
  const hasId = Object.prototype.hasOwnProperty.call(target, 'id');
  const hasPath = Object.prototype.hasOwnProperty.call(target, 'path');
  if (hasId === hasPath) {
    throw svgErr('svg_target_invalid', 'target 必须且只能包含 id 或 path 之一');
  }
  let node;
  if (hasId) {
    if (typeof target.id !== 'string' || target.id === '') {
      throw svgErr('svg_target_invalid', 'target.id 必须是非空字符串');
    }
    node = tree.byId.get(target.id);
    if (!node) throw svgErr('svg_target_not_found', `未找到 id="${target.id}" 的元素`, { id: target.id });
  } else {
    const p = target.path;
    // 空 path [] = root 本身，合法
    if (!Array.isArray(p) || p.some(x => !Number.isInteger(x) || x < 0)) {
      throw svgErr('svg_target_invalid', 'target.path 必须是非负整数数组');
    }
    node = tree.root;
    for (let d = 0; d < p.length; d += 1) {
      const next = node.children[p[d]];
      if (!next) throw svgErr('svg_target_not_found', `路径越界：[${p.join(',')}] 第 ${d} 步`, { path: p });
      node = next;
    }
  }
  if (target.tag !== undefined) {
    if (typeof target.tag !== 'string') throw svgErr('svg_target_invalid', 'target.tag 必须是字符串');
    if (node.tag !== target.tag) {
      throw svgErr('svg_target_tag_mismatch', `目标标签为 <${node.tag}>，期望 <${target.tag}>`, { actual: node.tag, expected: target.tag });
    }
  }
  return node;
}

// ———— 安全校验 ————

/**
 * 属性安全校验（set_attr / insert markup 共用）：
 * on* 属性、危险 href（javascript:/vbscript:/data:text/html）、危险 style 表达式。
 */
function checkAttrSafety(name, value) {
  const n = String(name);
  if (/^on/i.test(n)) {
    throw svgErr('svg_unsafe_markup', `拒绝 on* 事件属性：${n}`, { reason: `on* 事件属性被拒绝：${n}` });
  }
  const lower = n.toLowerCase();
  if (lower === 'href' || lower === 'xlink:href') {
    const v = String(value).replace(/\s+/g, '').toLowerCase();
    if (DANGEROUS_HREF_RE.test(v)) {
      throw svgErr('svg_unsafe_markup', `拒绝危险 href：${n}=${String(value).slice(0, 60)}`, { reason: `href 值以 javascript:/vbscript:/data:text/html 开头：${n}` });
    }
  }
  if (lower === 'style') {
    const v = String(value).toLowerCase();
    if (v.includes('expression(') || v.includes('url(javascript:')) {
      throw svgErr('svg_unsafe_markup', 'style 值含危险表达式', { reason: 'style 值含 expression( 或 url(javascript:' });
    }
  }
}

/** insert markup 安全校验：禁用标签 + 全部属性走 checkAttrSafety。 */
function checkMarkupSafety(tree) {
  for (const el of tree.elements) {
    if (FORBIDDEN_TAGS.has(el.tag.toLowerCase())) {
      throw svgErr('svg_unsafe_markup', `拒绝危险标签 <${el.tag}>`, { reason: `markup 含被禁标签 <${el.tag}>` });
    }
    for (const a of el.attrs) checkAttrSafety(a.name, a.value);
  }
}

// ———— 转义与属性改写原语 ————

function escapeXmlText(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttrCore(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

/** 逻辑值 → 引号内安全值；优先保留偏好引号，冲突时换另一种引号，再冲突用实体转义。 */
function fitQuote(logicalValue, preferredQuote) {
  let s = escapeAttrCore(logicalValue);
  let quote = preferredQuote === "'" ? "'" : '"';
  if (s.includes(quote)) {
    const other = quote === '"' ? "'" : '"';
    if (!s.includes(other)) quote = other;
    else s = s.split(quote).join(quote === '"' ? '&quot;' : '&apos;');
  }
  return { value: s, quote };
}


module.exports = {
  OPS,
  FORBIDDEN_TAGS,
  RAW_TEXT_TAGS,
  DANGEROUS_HREF_RE,
  TAG_NAME_RE,
  ATTR_NAME_RE,
  UNQUOTED_VALUE_RE,
  WS_RE,
  isWs,
  svgErr,
  sha256,
  parseSvg,
  pathOf,
  resolveByPath,
  resolveTarget,
  checkAttrSafety,
  checkMarkupSafety,
  escapeXmlText,
  escapeAttrCore,
  fitQuote
};
