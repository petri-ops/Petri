// scene3d validation layer — extracted from scene3d.js (2026-12-22 LARGE-FILE-OPT)
'use strict';


const { isPlainObject } = require('../../../vendor/std/is-plain-object');

/**
 * helpers/scene3d.js — NEXT-04A SceneSpec v1 纯函数层。
 *
 * 单一源真相：SceneSpec 可 diff/校验/哈希/工作流；GLB/STL/OBJ 只是导出物。
 * 不执行任意 JS、不读网络、不做任意路径；渲染/导出由受控 provider 承担。
 */

const crypto = require('node:crypto');
const { meshFormatForPath, textureFormatForPath } = require('./mesh-assets');
// BLOCK-498（P3-03 v2b 后端契约票）——特征库单源（D1 基元自动派生 + D2 引用解析）；
// 内核哈希不作特征 id（探针定案），禁 OCCT 建模 API（D3，静态负测守护）。
const model3dFeatures = require('./model3d-features');

const SCENE_VERSION = 'scene3d/v1';
const UNITS = new Set(['mm']);
const COORDINATE_SYSTEMS = new Set(['z-up-right-handed']);
const NODE_TYPES = new Set(['box', 'cylinder', 'sphere', 'plane', 'group', 'mesh-reference']);
// BLOCK-322 P2-02：灯种与引擎名的唯一声明处（Python 构建脚本与前端镜像由对账门逐值核对）。
const LIGHT_KINDS = new Set(['sun', 'point', 'spot', 'area']);
const RENDER_ENGINES = new Set(['workbench', 'cycles']);
// BLOCK-322 P3-01：几何操作白名单。求值只发生在 Blender（唯一执行器）；
// 预览端不参与建模，避免造出第二套几何内核（见 plan §4 红线 2）。
const MODIFIER_KINDS = new Set(['bevel', 'array', 'boolean']);
const BOOLEAN_OPERATIONS = new Set(['union', 'difference', 'intersect']);
const MODIFIER_FIELDS = {
  bevel: ['kind', 'width', 'segments'],
  array: ['kind', 'count', 'offset'],
  boolean: ['kind', 'operation', 'target'],
};
// BLOCK-322 P2-03 — 材质白名单。贴图走 helpers/mesh-assets 的资产单源（工作区相对路径 +
// sha256 锚定 + 大小上限），与 mesh-reference 同一执法口径；未声明的字段一律拒收，
// 免得「写了个 metalness 结果两边都不认」成为第三类静默失真。
const MATERIAL_FIELDS = ['color', 'roughness', 'metallic', 'emissive', 'baseColorTexture', 'densityKgM3'];
// BLOCK-322 P3-02a — 装配约束白名单。求值只发生在 resolveSceneSpec（唯一真值处），
// 结果烘进 transform 后交给 Blender；构建脚本与预览端都不再各自解一遍（红线 2）。
const CONSTRAINT_KINDS = new Set(['align', 'distance', 'angle', 'mate']);
const CONSTRAINT_AXES = new Set(['x', 'y', 'z']);
const MATE_FACES = Object.freeze(['+x', '-x', '+y', '-y', '+z', '-z']);
const MATE_FACE_SET = new Set(MATE_FACES);
const MATE_FACE_AXIS = {
  '+x': { axis: 'x', sign: 1 }, '-x': { axis: 'x', sign: -1 },
  '+y': { axis: 'y', sign: 1 }, '-y': { axis: 'y', sign: -1 },
  '+z': { axis: 'z', sign: 1 }, '-z': { axis: 'z', sign: -1 },
};
// RULING-04 第一切片：只对「无旋转、轴对齐的平面」做贴合；曲面/边/旋转/任意 B-rep 仍显式拒绝。
const MATE_PLANAR_FACES = Object.freeze({
  box: ['+x', '-x', '+y', '-y', '+z', '-z'],
  cylinder: ['+z', '-z'],
  plane: ['+z', '-z'],
});
// BLOCK-333 — `id` 纳入白名单：`remove_constraint` 与 UI 的「移除」按钮本就按 `c.id` 寻址
// （scene3d.js remove_constraint / SceneConstraintEditor `disabled={!row.id}`），但创建侧从不
// 分配 id、白名单也不收 id ⇒ 约束一旦建出就再也删不掉（实机腿 UI-639a 抓到）。这里是**补回
// 既有契约**而不是新能力：id 可选（用户手写 SceneSpec 可省略），创建时自动分配唯一 id。
const CONSTRAINT_FIELDS = {
  align: ['id', 'kind', 'a', 'b', 'axis'],
  distance: ['id', 'kind', 'a', 'b', 'axis', 'value'],
  angle: ['id', 'kind', 'a', 'b', 'axis', 'value'],
  // BLOCK-498（P3-03 v2b 后端契约票，D2 ruled additive 白名单加键）——aFeature/bFeature 可选
  // 特征锚；旧键零迁移，aFace/bFace 仍是求值主键。
  mate: ['id', 'kind', 'a', 'b', 'aFace', 'bFace', 'offset', 'aFeature', 'bFeature'],
};
/** 每条约束只改写 b 的指定分量：align/distance/mate 定位置，angle 定姿态。 */
const CONSTRAINT_TARGET_FIELD = { align: 'position', distance: 'position', angle: 'rotation', mate: 'position' };
const AXIS_INDEX = { x: 0, y: 1, z: 2 };
const CONFLICT_TOLERANCE = 1e-9;
const LIMITS = Object.freeze({
  maxNodes: 500,
  maxParameters: 200,
  maxConstraints: 200,
  maxDimensionMm: 1_000_000,
  maxKeyLength: 80,
  maxResolutionPx: 4096,
  maxLights: 16,
  maxModifiers: 8,
  maxFeatures: 64,
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= LIMITS.maxDimensionMm;
}

function isSafeId(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= LIMITS.maxKeyLength
    && /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(value);
}

function isSafeRelativePath(value) {
  const text = String(value || '').replace(/\\/g, '/');
  return Boolean(text)
    && !text.startsWith('/')
    && !/^[A-Za-z]:/.test(text)
    && !text.split('/').some((part) => part === '..' || part === '');
}

function validateVector(value) {
  return Array.isArray(value) && value.length === 3 && value.every(finiteNumber);
}

function validateColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

function sameVector(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === 3 && b.length === 3
    && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/**
 * BLOCK-322 P2-01 — 声明相机：position/target 必填，up 非零，fov 在 (1,179)，
 * 正交投影必须给 orthoScaleMm。退化视线（position===target）直接拒绝，
 * 免得渲染阶段才发现「拍不到东西」。
 */
function validateCamera(camera, errors) {
  if (!isPlainObject(camera)) {
    errors.push('camera 必须是对象');
    return;
  }
  const hasPosition = validateVector(camera.position);
  const hasTarget = validateVector(camera.target);
  if (!hasPosition) errors.push('camera.position 非法');
  if (!hasTarget) errors.push('camera.target 非法');
  if (hasPosition && hasTarget && sameVector(camera.position, camera.target)) {
    errors.push('camera 视线退化（position 与 target 重合）');
  }
  if (camera.up !== undefined) {
    if (!validateVector(camera.up) || (camera.up[0] === 0 && camera.up[1] === 0 && camera.up[2] === 0)) {
      errors.push('camera.up 必须是非零三维向量');
    } else if (hasPosition && hasTarget) {
      const forward = camera.target.map((value, index) => value - camera.position[index]);
      const cross = [
        camera.up[1] * forward[2] - camera.up[2] * forward[1],
        camera.up[2] * forward[0] - camera.up[0] * forward[2],
        camera.up[0] * forward[1] - camera.up[1] * forward[0],
      ];
      const forwardLength = Math.hypot(...forward);
      const upLength = Math.hypot(...camera.up);
      if (forwardLength > 0 && upLength > 0 && Math.hypot(...cross) / (forwardLength * upLength) < 1e-9) {
        errors.push('camera.up 与视线共线，无法确定倾角');
      }
    }
  }
  if (camera.fovDeg !== undefined && (!finiteNumber(camera.fovDeg) || camera.fovDeg <= 1 || camera.fovDeg >= 179)) {
    errors.push('camera.fovDeg 须在 (1,179) 度之间');
  }
  const projection = camera.projection === undefined ? 'perspective' : camera.projection;
  if (!['perspective', 'orthographic'].includes(projection)) errors.push('camera.projection 只支持 perspective/orthographic');
  if (projection === 'orthographic') {
    if (!finiteNumber(camera.orthoScaleMm) || camera.orthoScaleMm <= 0) errors.push('camera.orthoScaleMm 在正交投影下必填且须 >0');
  } else if (camera.orthoScaleMm !== undefined && (!finiteNumber(camera.orthoScaleMm) || camera.orthoScaleMm <= 0)) {
    errors.push('camera.orthoScaleMm 非法');
  }
}

/** BLOCK-322 P2-01 — 渲染分辨率（不写则沿用提供方默认 800×600）。 */
function validateRenderSettings(render, errors) {
  if (!isPlainObject(render)) {
    errors.push('render 必须是对象');
    return;
  }
  for (const key of ['width', 'height']) {
    const value = render[key];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < 16 || value > LIMITS.maxResolutionPx) {
      errors.push(`render.${key} 须是 16..${LIMITS.maxResolutionPx} 的整数`);
    }
  }
}

function validateParameterRef(value, parameters, errors, where) {
  if (typeof value === 'number') {
    if (!finiteNumber(value) || value <= 0) errors.push(`${where} 必须是 >0 的有限数值`);
    return;
  }
  if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(parameters, value)) {
    return;
  }
  errors.push(`${where} 引用未知参数 ${String(value)}`);
}

/**
 * BLOCK-322 P3-01 — 节点级几何操作白名单校验（形状与参数）。
 * 引用合法性（boolean 目标必须是更早的已存在节点）在 validateSceneSpec 的二次遍历里查，
 * 与 constraints 同一手法：此处还不知道全量节点 id。
 */
// BLOCK-498（P3-03 v2b D1/D2 后端契约）——特征引用与派生缓存。
const FEATURE_ID_RE = /^feat:[0-9a-f]{24}$/;
const FEATURE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_:+-]{0,63}$/;
const FEATURE_KIND_SET = new Set(model3dFeatures.FEATURE_KINDS);

/**
 * 节点特征表的源版本键（D1 派生缓存）：导入件=sourceSha256；基元=dimensions 规范指纹。
 * 无法派生（group 等）返回 null。
 */
function featureVersionKeyOf(node) {
  if (node.type === 'mesh-reference') {
    const sha = String(node.source?.sourceSha256 || '');
    return /^[a-f0-9]{64}$/i.test(sha) ? sha.toLowerCase() : null;
  }
  if (isPlainObject(node.dimensions) && Object.keys(node.dimensions).length > 0) {
    const canonical = Object.entries(node.dimensions)
      .sort(([keyA], [keyB]) => (keyA < keyB ? -1 : keyA > keyB ? 1 : 0))
      .map(([dimKey, dimValue]) => `${dimKey}:${JSON.stringify(dimValue)}`).join('|');
    return crypto.createHash('sha256').update(`features/v1|${node.type}|${canonical}`).digest('hex');
  }
  return null;
}

/** 节点 features[] 形状与版本键校验（D1：与源不一致 fail-closed）。 */
function validateNodeFeatures(node, where, errors) {
  if (node.features === undefined && node.featuresVersionKey === undefined) return;
  if (node.features !== undefined && !Array.isArray(node.features)) {
    errors.push(`${where}.features 必须是数组`);
    return;
  }
  if (!Array.isArray(node.features) || node.features.length === 0) {
    errors.push(`${where}.featuresVersionKey 需与非空 features 同时提供`);
    return;
  }
  if (node.features.length > LIMITS.maxFeatures) errors.push(`${where}.features 数量超限`);
  for (const [fi, row] of node.features.entries()) {
    const fw = `${where}.features[${fi}]`;
    if (!isPlainObject(row)) { errors.push(`${fw} 必须是对象`); continue; }
    if (!FEATURE_ID_RE.test(String(row.id || ''))) errors.push(`${fw}.id 非法（须为几何签名 feat:+24hex）`);
    if (!FEATURE_KIND_SET.has(row.kind)) errors.push(`${fw}.kind 非法（${model3dFeatures.FEATURE_KINDS.join('/')})`);
    if (row.feature !== undefined && (typeof row.feature !== 'string' || !FEATURE_NAME_RE.test(row.feature))) errors.push(`${fw}.feature 非法`);
  }
  if (typeof node.featuresVersionKey !== 'string' || !/^[a-f0-9]{64}$/i.test(node.featuresVersionKey)) {
    errors.push(`${where}.featuresVersionKey 非法（64hex 源版本键）`);
    return;
  }
  const currentKey = featureVersionKeyOf(node);
  if (currentKey === null) {
    errors.push(`${where}.features 无法派生源版本键（节点缺 sourceSha256/dimensions）`);
    return;
  }
  if (currentKey !== String(node.featuresVersionKey).toLowerCase()) {
    errors.push('features_stale_version_mismatch');
  }
}

/**
 * D2 引用解析：aFeature/bFeature 须在该节点特征表（在册 id 或 feature 名）可解析；
 * 节点无特征表（旧场景）跳过解析（零迁移，求值回落 aFace 语义）。返回 null=可放行/无表。
 */
function resolveConstraintFeature(node, ref) {
  if (!Array.isArray(node.features)) return { ok: true, row: null };
  const row = node.features.find((f) => isPlainObject(f) && (f.id === ref || f.feature === ref));
  if (!row) return { ok: false, row: null };
  return { ok: true, row };
}

function validateModifiers(node, index, errors) {
  const where = `nodes[${index}]`;
  if (node.modifiers === undefined) return;
  if (!Array.isArray(node.modifiers)) {
    errors.push(`${where}.modifiers 必须是数组`);
    return;
  }
  if (node.modifiers.length === 0) {
    errors.push(`${where}.modifiers 不能为空数组`);
    return;
  }
  if (node.modifiers.length > LIMITS.maxModifiers) errors.push(`${where}.modifiers 数量超限（≤${LIMITS.maxModifiers}）`);
  node.modifiers.forEach((modifier, position) => {
    const at = `${where}.modifiers[${position}]`;
    if (!isPlainObject(modifier)) {
      errors.push(`${at} 必须是对象`);
      return;
    }
    if (!MODIFIER_KINDS.has(modifier.kind)) {
      errors.push(`${at}.kind 只支持 bevel/array/boolean`);
      return;
    }
    for (const key of Object.keys(modifier)) {
      if (!MODIFIER_FIELDS[modifier.kind].includes(key)) errors.push(`${at}.${key} 不在 ${modifier.kind} 白名单`);
    }
    if (modifier.kind === 'bevel') {
      if (!finiteNumber(modifier.width) || modifier.width <= 0 || modifier.width > 100) {
        errors.push(`${at}.width 须在 (0,100] mm`);
      }
      if (modifier.segments !== undefined
        && (!Number.isInteger(modifier.segments) || modifier.segments < 1 || modifier.segments > 8)) {
        errors.push(`${at}.segments 须是 1..8 的整数`);
      }
    } else if (modifier.kind === 'array') {
      if (!Number.isInteger(modifier.count) || modifier.count < 1 || modifier.count > 64) {
        errors.push(`${at}.count 须是 1..64 的整数`);
      }
      if (modifier.offset !== undefined && !validateVector(modifier.offset)) errors.push(`${at}.offset 非法`);
    } else {
      if (!BOOLEAN_OPERATIONS.has(modifier.operation)) errors.push(`${at}.operation 只支持 union/difference/intersect`);
      if (!isSafeId(modifier.target)) errors.push(`${at}.target 非法`);
    }
  });
}

/**
 * BLOCK-322 P2-03 — 材质与基础色贴图声明校验。
 * 贴图与 mesh-reference 同执法口径：工作区相对路径 + 格式白名单（helpers/mesh-assets 单源）
 * + sha256 必填；越界即拒，不静默忽略（否则又是一类「写了但不生效」）。
 */
function validateMaterial(node, where, errors) {
  const material = node.material;
  if (material === undefined) return;
  if (!isPlainObject(material)) {
    errors.push(`${where}.material 必须是对象`);
    return;
  }
  for (const key of Object.keys(material)) {
    if (!MATERIAL_FIELDS.includes(key)) errors.push(`${where}.material.${key} 不在材质白名单`);
  }
  if (material.color !== undefined && !validateColor(material.color)) errors.push(`${where}.material.color 非法`);
  for (const key of ['roughness', 'metallic']) {
    if (material[key] !== undefined
      && (!finiteNumber(material[key]) || material[key] < 0 || material[key] > 1)) {
      errors.push(`${where}.material.${key} 须在 0..1`);
    }
  }
  if (material.emissive !== undefined && !validateColor(material.emissive)) errors.push(`${where}.material.emissive 非法`);
  if (material.densityKgM3 !== undefined
    && (!finiteNumber(material.densityKgM3) || material.densityKgM3 < 0.1 || material.densityKgM3 > 30000)) {
    errors.push(`${where}.material.densityKgM3 须在 0.1..30000`);
  }
  if (material.baseColorTexture === undefined) return;
  const texture = material.baseColorTexture;
  if (!isPlainObject(texture) || !isSafeRelativePath(texture.path)) errors.push(`${where}.material.baseColorTexture.path 非法`);
  else if (!textureFormatForPath(texture.path)) errors.push('texture_format_unsupported');
  if (!isPlainObject(texture) || !/^[a-f0-9]{64}$/i.test(String(texture.sourceSha256 || ''))) {
    errors.push('texture_source_hash_required');
  }
}

function validateNode(node, index, parameters, ids, errors) {
  const where = `nodes[${index}]`;
  if (!isPlainObject(node)) {
    errors.push(`${where} 必须是对象`);
    return;
  }
  if (!isSafeId(node.id)) errors.push(`${where}.id 非法`);
  else if (ids.has(node.id)) errors.push(`重复节点 id ${node.id}`);
  else ids.add(node.id);
  if (!NODE_TYPES.has(node.type)) errors.push(`${where}.type 非法`);
  if (node.transform !== undefined) {
    if (!isPlainObject(node.transform)) errors.push(`${where}.transform 必须是对象`);
    else {
      if (node.transform.position !== undefined && !validateVector(node.transform.position)) errors.push(`${where}.transform.position 非法`);
      if (node.transform.rotation !== undefined && !validateVector(node.transform.rotation)) errors.push(`${where}.transform.rotation 非法`);
    }
  }
  validateMaterial(node, where, errors);
  if (node.type === 'box') {
    for (const key of ['width', 'height', 'depth']) {
      if (!isPlainObject(node.dimensions) || node.dimensions[key] === undefined) errors.push(`${where}.dimensions.${key} 缺失`);
      else validateParameterRef(node.dimensions[key], parameters, errors, `${where}.dimensions.${key}`);
    }
  } else if (node.type === 'cylinder') {
    for (const key of ['radius', 'height']) {
      if (!isPlainObject(node.dimensions) || node.dimensions[key] === undefined) errors.push(`${where}.dimensions.${key} 缺失`);
      else validateParameterRef(node.dimensions[key], parameters, errors, `${where}.dimensions.${key}`);
    }
  } else if (node.type === 'sphere') {
    if (!isPlainObject(node.dimensions) || node.dimensions.radius === undefined) errors.push(`${where}.dimensions.radius 缺失`);
    else validateParameterRef(node.dimensions.radius, parameters, errors, `${where}.dimensions.radius`);
  } else if (node.type === 'plane') {
    for (const key of ['width', 'height']) {
      if (!isPlainObject(node.dimensions) || node.dimensions[key] === undefined) errors.push(`${where}.dimensions.${key} 缺失`);
      else validateParameterRef(node.dimensions[key], parameters, errors, `${where}.dimensions.${key}`);
    }
  } else if (node.type === 'mesh-reference') {
    if (!isPlainObject(node.source) || !isSafeRelativePath(node.source.path)) errors.push(`${where}.source.path 非法`);
    else if (!meshFormatForPath(node.source.path)) errors.push('mesh_format_unsupported');
    if (!isPlainObject(node.source) || !/^[a-f0-9]{64}$/i.test(String(node.source.sourceSha256 || ''))) {
      errors.push('mesh_source_hash_required');
    }
  }
  validateNodeFeatures(node, where, errors);
  validateModifiers(node, index, errors);
}

/**
 * BLOCK-322 P2-02 — 灯光与环境声明校验。
 *
 * 引擎策略由构建脚本按声明决定（实测：Blender 4.5.10 无头 Cycles CPU 640×480/8 采样 0.61s 可用，
 * EEVEE Next 无头走软件回退 13.3s 不可用）：未声明灯光/环境时仍是 BLENDER_WORKBENCH，
 * 声明后才切 CYCLES——否则「加了灯但灯不起作用」会被静默吞掉。
 */
function validateLight(light, index, errors, ids) {
  const where = `lights[${index}]`;
  if (!isPlainObject(light)) {
    errors.push(`${where} 必须是对象`);
    return;
  }
  if (!isSafeId(light.id)) errors.push(`${where}.id 非法`);
  else if (ids.has(light.id)) errors.push(`重复灯光 id ${light.id}`);
  else ids.add(light.id);
  if (!LIGHT_KINDS.has(light.kind)) errors.push(`${where}.kind 只支持 sun/point/spot/area`);
  if (!finiteNumber(light.energy) || light.energy < 0 || light.energy > 1000) errors.push(`${where}.energy 须在 0..1000`);
  if (light.color !== undefined && !validateColor(light.color)) errors.push(`${where}.color 非法`);
  if (!validateVector(light.position)) errors.push(`${where}.position 非法`);
  if (light.target !== undefined && !validateVector(light.target)) errors.push(`${where}.target 非法`);
  if (light.size !== undefined && (!finiteNumber(light.size) || light.size < 0)) errors.push(`${where}.size 非法`);
  if (light.spotDeg !== undefined && (!finiteNumber(light.spotDeg) || light.spotDeg <= 1 || light.spotDeg >= 179)) {
    errors.push(`${where}.spotDeg 须在 (1,179) 度之间`);
  }
}

function validateEnvironment(environment, errors) {
  if (!isPlainObject(environment)) {
    errors.push('environment 必须是对象');
    return;
  }
  if (environment.background !== undefined && !validateColor(environment.background)) {
    errors.push('environment.background 须是 #rrggbb');
  }
  if (environment.worldStrength !== undefined
    && (!finiteNumber(environment.worldStrength) || environment.worldStrength < 0 || environment.worldStrength > 10)) {
    errors.push('environment.worldStrength 须在 0..10');
  }
  if (environment.samples !== undefined
    && (!Number.isInteger(environment.samples) || environment.samples < 1 || environment.samples > 128)) {
    errors.push('environment.samples 须是 1..128 的整数');
  }
  if (environment.engine !== undefined && !RENDER_ENGINES.has(environment.engine)) {
    errors.push('environment.engine 只支持 workbench/cycles');
  }
}

/**
 * boolean 目标必须是「更早的已存在节点」：Blender 侧按节点顺序求值，后建的刀体不能
 * 给先建的节点当刀（顺序不确定 = 同一 SceneSpec 两次构建结果不同的隐患）。
 */
function validateModifierReferences(nodes, errors) {
  const firstIndexOf = new Map();
  nodes.forEach((node, index) => {
    const id = isPlainObject(node) && typeof node.id === 'string' ? node.id : null;
    if (id && !firstIndexOf.has(id)) firstIndexOf.set(id, index);
  });
  nodes.forEach((node, index) => {
    if (!isPlainObject(node) || !Array.isArray(node.modifiers)) return;
    node.modifiers.forEach((modifier, position) => {
      if (!isPlainObject(modifier) || modifier.kind !== 'boolean') return;
      const target = modifier.target;
      if (typeof target !== 'string' || !target) return;
      if (target === node.id) {
        errors.push(`nodes[${index}].modifiers[${position}] 不能对节点自身做 boolean`);
        return;
      }
      const targetIndex = firstIndexOf.get(target);
      if (targetIndex === undefined) errors.push(`boolean 目标 ${target} 不是已存在节点`);
      else if (targetIndex >= index) errors.push(`boolean 目标 ${target} 必须排在被操作节点之前`);
    });
  });
}

/**
 * BLOCK-322 P3-02a — 约束声明校验（形状与引用）。
 * 过约束（同一分量被定为两个不同值）要到 resolve 才知道，此处只保证能安全求值。
 */

module.exports = {
  crypto,
  model3dFeatures,
  SCENE_VERSION,
  UNITS,
  COORDINATE_SYSTEMS,
  NODE_TYPES,
  LIGHT_KINDS,
  RENDER_ENGINES,
  MODIFIER_KINDS,
  BOOLEAN_OPERATIONS,
  MODIFIER_FIELDS,
  MATERIAL_FIELDS,
  CONSTRAINT_KINDS,
  CONSTRAINT_AXES,
  MATE_FACES,
  MATE_FACE_SET,
  MATE_FACE_AXIS,
  MATE_PLANAR_FACES,
  CONSTRAINT_FIELDS,
  CONSTRAINT_TARGET_FIELD,
  AXIS_INDEX,
  CONFLICT_TOLERANCE,
  LIMITS,
  clone,
  finiteNumber,
  isSafeId,
  isSafeRelativePath,
  validateVector,
  validateColor,
  sameVector,
  validateCamera,
  validateRenderSettings,
  validateParameterRef,
  FEATURE_ID_RE,
  FEATURE_NAME_RE,
  FEATURE_KIND_SET,
  featureVersionKeyOf,
  validateNodeFeatures,
  resolveConstraintFeature,
  validateModifiers,
  validateMaterial,
  validateNode,
  validateLight,
  validateEnvironment,
  validateModifierReferences,
};
