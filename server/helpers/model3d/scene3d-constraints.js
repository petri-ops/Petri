// scene3d constraint/joint/SceneSpec validation — split from scene3d-validation.js (2026-12-22 LARGE-FILE-OPT)
'use strict';

const { isPlainObject } = require('../../../vendor/std/is-plain-object');
const {
  SCENE_VERSION,
  UNITS,
  COORDINATE_SYSTEMS,
  CONSTRAINT_KINDS,
  CONSTRAINT_AXES,
  MATE_FACES,
  MATE_FACE_SET,
  MATE_FACE_AXIS,
  MATE_PLANAR_FACES,
  CONSTRAINT_FIELDS,
  LIMITS,
  finiteNumber,
  isSafeId,
  validateVector,
  validateCamera,
  validateRenderSettings,
  FEATURE_ID_RE,
  FEATURE_NAME_RE,
  resolveConstraintFeature,
  validateNode,
  validateLight,
  validateEnvironment,
  validateModifierReferences
} = require('./scene3d-validation');

function validateConstraints(constraints, nodesById, errors) {
  if (!Array.isArray(constraints)) {
    errors.push('constraints 必须是数组');
    return;
  }
  if (constraints.length > LIMITS.maxConstraints) {
    errors.push('约束数量超限');
    return;
  }
  const seenIds = new Set();
  constraints.forEach((constraint, index) => {
    const where = `constraints[${index}]`;
    if (!isPlainObject(constraint)) {
      errors.push(`${where} 必须是对象`);
      return;
    }
    if (!CONSTRAINT_KINDS.has(constraint.kind)) {
      errors.push(`${where}.kind 只支持 align/distance/angle/mate`);
      return;
    }
    for (const key of Object.keys(constraint)) {
      if (!CONSTRAINT_FIELDS[constraint.kind].includes(key)) errors.push(`${where}.${key} 不在 ${constraint.kind} 白名单`);
    }
    // BLOCK-333 — id 可选但必须安全且唯一（remove_constraint 按 id 寻址，重复会让移除删错条）。
    if (constraint.id !== undefined) {
      if (!isSafeId(constraint.id)) errors.push(`${where}.id 非法`);
      else if (seenIds.has(constraint.id)) errors.push(`${where}.id 重复`);
      else seenIds.add(constraint.id);
    }
    if (!isSafeId(constraint.a) || !isSafeId(constraint.b)) errors.push(`${where} 节点 id 非法`);
    else if (!nodesById.has(constraint.a) || !nodesById.has(constraint.b)) errors.push(`${where} 引用未知节点`);
    else if (constraint.a === constraint.b) errors.push(`${where} 不能约束自身`);
    if (constraint.kind === 'mate') {
      const aNode = nodesById.get(constraint.a);
      const bNode = nodesById.get(constraint.b);
      if (!MATE_FACE_SET.has(constraint.aFace) || !MATE_FACE_SET.has(constraint.bFace)) {
        errors.push(`${where} aFace/bFace 只支持 ${MATE_FACES.join('/')}`);
        return;
      }
      if (constraint.offset !== undefined && !finiteNumber(constraint.offset)) {
        errors.push(`${where}.offset 必须是有限数值（mm）`);
      }
      // BLOCK-498（D2 additive 白名单键）——aFeature/bFeature 可选特征锚：格式（禁 nodeId#featureId
      // 字符串语法）+ 节点特征表可解析 + 平面性（曲面/边=v2c 不在本票，显式拒绝不静默）。
      for (const [sideKey, ref] of [['aFeature', constraint.aFeature], ['bFeature', constraint.bFeature]]) {
        if (ref === undefined) continue;
        const refStr = String(ref);
        const nodeRef = sideKey === 'aFeature' ? constraint.a : constraint.b;
        if (refStr.includes('#') || (!FEATURE_ID_RE.test(refStr) && !FEATURE_NAME_RE.test(refStr))) {
          errors.push(`${where}.${sideKey} 非法（须为几何签名 feat:+24hex 或特征名；禁 nodeId#featureId 字符串语法）`);
          continue;
        }
        const refNode = nodesById.get(nodeRef);
        if (!refNode) continue;
        const resolved = resolveConstraintFeature(refNode, refStr);
        if (!resolved.ok) {
          errors.push(`constraint_feature_unresolved: ${where}.${sideKey} ${refStr} 不在 ${nodeRef} 特征表`);
        } else if (resolved.row && resolved.row.kind !== 'plane') {
          errors.push(`mate_feature_not_planar: ${where}.${sideKey} ${refStr} kind=${resolved.row.kind}（本票只解平面贴合；曲面/边=v2c）`);
        }
      }
      for (const [side, node, face] of [['a', aNode, constraint.aFace], ['b', bNode, constraint.bFace]]) {
        if (!node) continue;
        const faces = MATE_PLANAR_FACES[node.type];
        if (!faces) errors.push(`${where}.${side} 节点类型 ${node.type} 不支持 mate（平面特征表：box/cylinder/plane；sphere/其他类型属 v2b+ 扩展）`);
        else if (!faces.includes(face)) errors.push(`${where}.${side}Face ${face} 不是 ${node.type} 的可贴合平面`);
        // P3-03 v2a — 旋转平面贴合已支持（局→世合成 Rz·Ry·Rx 与 Blender 同源，探针定案）；
        // 仅曲面/边（v2c）与任意 B-rep 仍拒绝（MATE_PLANAR_FACES 白名单兜住）。
      }
      const aAxis = MATE_FACE_AXIS[constraint.aFace];
      const bAxis = MATE_FACE_AXIS[constraint.bFace];
      if (aAxis && bAxis && (aAxis.axis !== bAxis.axis || aAxis.sign !== -bAxis.sign)) {
        errors.push(`${where} mate 需要法向相反的同轴平面（${constraint.aFace}/${constraint.bFace}）`);
      }
      return;
    }
    if (!CONSTRAINT_AXES.has(constraint.axis)) errors.push(`${where}.axis 非法`);
    if (constraint.kind !== 'align' && !finiteNumber(constraint.value)) {
      errors.push(`${where}.value 必须是有限数值（${constraint.kind === 'distance' ? 'mm，可为负' : '度，可为负'}）`);
    }
  });
}

function validateMetadataTolerances(metadata, ids, errors) {
  if (!isPlainObject(metadata) || metadata.tolerances === undefined) return;
  const list = metadata.tolerances;
  if (!Array.isArray(list)) { errors.push('metadata.tolerances 必须是数组'); return; }
  if (list.length > 50) errors.push('metadata.tolerances 数量超限');
  list.slice(0, 50).forEach((row, index) => {
    const where = `metadata.tolerances[${index}]`;
    if (!isPlainObject(row)) { errors.push(`${where} 必须是对象`); return; }
    if (typeof row.nodeId !== 'string' || !ids.has(row.nodeId)) errors.push(`${where}.nodeId 不存在`);
    if (typeof row.feature !== 'string' || !row.feature.trim() || row.feature.length > 80) errors.push(`${where}.feature 非法`);
    for (const key of ['nominal', 'lower', 'upper']) {
      if (!finiteNumber(row[key])) errors.push(`${where}.${key} 须为有限数值`);
    }
    if (finiteNumber(row.lower) && finiteNumber(row.upper) && row.lower > row.upper) errors.push(`${where}.lower 不能大于 upper`);
    if (row.unit !== 'mm') errors.push(`${where}.unit 必须是 mm`);
  });
}

// BLOCK-460 — 运动关节白名单（charter §3.2：SceneSpec v1 是唯一场景真相，joints 是它的
// additive 段而非第二套 IR）。kind 值域取 BLOCK-459 探针实测的**导出层**四值
//（acceptance/block-459/PROBE-REPORT.md §2）：程序层叫 free，导出层写 floating，IR 取导出层。
// 角度=度、长度=mm（场景单位制，与 constraints/transform 同制）；换算在归一器（scene3d-import）。
const JOINT_KINDS = new Set(['revolute', 'prismatic', 'continuous', 'floating']);
const JOINT_FIELD_WHITELIST = ['id', 'child', 'parent', 'kind', 'axis', 'range', 'follows', 'ratio', 'label'];

/**
 * BLOCK-460 — 运动关节段校验（additive：constraints/lights 同款，无 joints 时零行为变化）。
 * fail-closed：引用必须在场、follows 禁自环/悬空、range 仅 revolute/prismatic 且必须含 0。
 */
function validateJoints(joints, nodesById, errors) {
  if (!Array.isArray(joints)) {
    errors.push('joints 必须是数组');
    return;
  }
  if (joints.length > LIMITS.maxNodes) errors.push('关节数量超限');
  // 第一遍先收集 id：follows 允许前向引用（mimic 可指向后声明的关节）
  const jointIds = new Set();
  for (const joint of joints) {
    if (isPlainObject(joint) && isSafeId(joint.id) && !jointIds.has(joint.id)) jointIds.add(joint.id);
  }
  const seenJointIds = new Set();
  joints.forEach((joint, index) => {
    const where = `joints[${index}]`;
    if (!isPlainObject(joint)) {
      errors.push(`${where} 必须是对象`);
      return;
    }
    for (const key of Object.keys(joint)) {
      if (!JOINT_FIELD_WHITELIST.includes(key)) errors.push(`${where}.${key} 不在关节白名单`);
    }
    if (!isSafeId(joint.id)) errors.push(`${where}.id 非法`);
    else if (seenJointIds.has(joint.id)) errors.push(`${where}.id 重复 ${joint.id}`);
    else seenJointIds.add(joint.id);
    if (typeof joint.child !== 'string' || !nodesById.has(joint.child)) errors.push(`${where}.child 不存在 ${joint.child ?? ''}`);
    if (typeof joint.parent !== 'string' || !nodesById.has(joint.parent)) errors.push(`${where}.parent 不存在 ${joint.parent ?? ''}`);
    if (!JOINT_KINDS.has(joint.kind)) errors.push(`${where}.kind 必须是 revolute|prismatic|continuous|floating`);
    if (joint.kind === 'floating') {
      if (joint.axis !== undefined) errors.push(`${where}.axis 在 floating 上不允许`);
      if (joint.range !== undefined) errors.push(`${where}.range 在 floating 上不允许`);
    } else if (joint.kind === 'continuous') {
      if (joint.range !== undefined) errors.push(`${where}.range 在 continuous 上不允许`);
      if (joint.axis !== undefined && !validateVector(joint.axis)) errors.push(`${where}.axis 必须是三维有限向量`);
    } else if (JOINT_KINDS.has(joint.kind)) {
      if (!validateVector(joint.axis)) errors.push(`${where}.axis 必须是三维有限向量`);
      if (isPlainObject(joint.range)) {
        const { min, max } = joint.range;
        if (!finiteNumber(min) || !finiteNumber(max)) errors.push(`${where}.range.min/max 必须是有限数值`);
        else {
          if (min > max) errors.push(`${where}.range.min 不能大于 max`);
          if (min > 0 || max < 0) errors.push(`${where}.range 必须包含 0（rest 位姿）`);
        }
      } else if (joint.follows === undefined) {
        // follows 关节的 range 可省（传动域跟随被跟随关节；探针实测导出层会带派生 range，在场则照校验）
        errors.push(`${where}.range 缺失（${joint.kind} 必须声明可动域）`);
      }
    }
    if (joint.follows !== undefined) {
      if (typeof joint.follows !== 'string' || !jointIds.has(joint.follows) || joint.follows === joint.id) {
        // 自环（follows 自己）或悬空（指向未声明关节）都拒绝
        errors.push(`${where}.follows 必须指向在场关节且不能自环`);
      } else if (joint.ratio === undefined || !finiteNumber(joint.ratio)) {
        errors.push(`${where}.ratio 缺失（follows 关节必须声明传动比）`);
      }
    } else if (joint.ratio !== undefined) {
      errors.push(`${where}.ratio 只允许与 follows 同现`);
    }
    if (joint.label !== undefined && (typeof joint.label !== 'string' || joint.label.length > 120)) {
      errors.push(`${where}.label 非法`);
    }
  });
}

function validateSceneSpec(input) {
  const errors = [];
  if (!isPlainObject(input)) return { ok: false, error: 'scene_invalid', errors: ['SceneSpec 必须是对象'] };
  if (input.version !== SCENE_VERSION) errors.push(`version 必须是 ${SCENE_VERSION}`);
  if (!UNITS.has(input.units)) errors.push('units 必须是 mm');
  if (!COORDINATE_SYSTEMS.has(input.coordinateSystem)) errors.push('coordinateSystem 必须是 z-up-right-handed');
  const parameters = isPlainObject(input.parameters) ? input.parameters : {};
  if (!isPlainObject(input.parameters)) errors.push('parameters 必须是对象');
  if (Object.keys(parameters).length > LIMITS.maxParameters) errors.push('参数数量超限');
  for (const [name, value] of Object.entries(parameters)) {
    if (!isSafeId(name)) errors.push(`参数名非法 ${name}`);
    if (!finiteNumber(value)) errors.push(`参数 ${name} 必须是有限数值`);
  }
  if (!Array.isArray(input.nodes) || input.nodes.length === 0) errors.push('nodes 必须是非空数组');
  if (Array.isArray(input.nodes) && input.nodes.length > LIMITS.maxNodes) errors.push('节点数量超限');
  const ids = new Set();
  if (Array.isArray(input.nodes)) input.nodes.forEach((node, index) => validateNode(node, index, parameters, ids, errors));
  const nodesById = new Map();
  if (Array.isArray(input.nodes)) input.nodes.forEach((node) => { if (isPlainObject(node) && isSafeId(node.id) && !nodesById.has(node.id)) nodesById.set(node.id, node); });
  if (input.constraints !== undefined) validateConstraints(input.constraints, nodesById, errors);
  if (input.joints !== undefined) validateJoints(input.joints, nodesById, errors);
  validateMetadataTolerances(input.metadata, ids, errors);
  if (Array.isArray(input.nodes)) validateModifierReferences(input.nodes, errors);
  if (input.camera !== undefined) validateCamera(input.camera, errors);
  if (input.render !== undefined) validateRenderSettings(input.render, errors);
  if (input.lights !== undefined) {
    if (!Array.isArray(input.lights)) errors.push('lights 必须是数组');
    else if (input.lights.length > LIMITS.maxLights) errors.push(`灯光数量超限（≤${LIMITS.maxLights}）`);
    else {
      const lightIds = new Set();
      input.lights.forEach((light, index) => validateLight(light, index, errors, lightIds));
    }
  }
  if (input.environment !== undefined) validateEnvironment(input.environment, errors);
  const uniqueErrors = [...new Set(errors)];
  if (uniqueErrors.includes('mesh_source_hash_required')) return { ok: false, error: 'mesh_source_hash_required', errors: uniqueErrors };
  if (uniqueErrors.includes('features_stale_version_mismatch')) return { ok: false, error: 'features_stale_version_mismatch', errors: uniqueErrors };
  if (uniqueErrors.includes('mesh_format_unsupported')) return { ok: false, error: 'mesh_format_unsupported', errors: uniqueErrors };
  if (uniqueErrors.includes('texture_source_hash_required')) return { ok: false, error: 'texture_source_hash_required', errors: uniqueErrors };
  if (uniqueErrors.includes('texture_format_unsupported')) return { ok: false, error: 'texture_format_unsupported', errors: uniqueErrors };
  if (uniqueErrors.some((error) => /未知参数/.test(error))) return { ok: false, error: 'invalid_reference', errors: uniqueErrors };
  if (uniqueErrors.length > 0) return { ok: false, error: 'scene_invalid', errors: uniqueErrors };
  return {
    ok: true,
    scene: input,
    stats: {
      nodes: input.nodes.length,
      parameters: Object.keys(parameters).length,
      constraints: Array.isArray(input.constraints) ? input.constraints.length : 0,
      joints: Array.isArray(input.joints) ? input.joints.length : 0,
      primitiveEstimate:
        input.nodes.filter((node) => ['box', 'cylinder', 'sphere', 'plane'].includes(node.type)).length,
    },
  };
}


module.exports = {
  validateConstraints,
  validateMetadataTolerances,
  JOINT_KINDS,
  JOINT_FIELD_WHITELIST,
  validateJoints,
  validateSceneSpec
};
