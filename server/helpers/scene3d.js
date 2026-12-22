'use strict';

const { stableStringify } = require('../../vendor/kernel/lib/canonical-json.js');
const { isPlainObject } = require('../../vendor/std/is-plain-object');
const model3dFeatures = require('./model3d/model3d-features');
const { sha256 } = require('./runtime/sha256');
const {
  SCENE_VERSION,
  MATE_FACE_AXIS,
  CONSTRAINT_TARGET_FIELD,
  AXIS_INDEX,
  CONFLICT_TOLERANCE,
  LIMITS,
  clone,
  finiteNumber,
  isSafeId,
  featureVersionKeyOf,
  resolveConstraintFeature,
} = require('./model3d/scene3d-validation');
const { JOINT_KINDS, validateJoints, validateSceneSpec } = require('./model3d/scene3d-constraints');

function resolveDimension(value, parameters) {
  return typeof value === 'string' ? parameters[value] : value;
}

function componentOf(node, field, axisIndex) {
  const list = isPlainObject(node.transform) ? node.transform[field] : undefined;
  const value = Array.isArray(list) ? list[axisIndex] : undefined;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function writeComponent(node, field, axisIndex, value) {
  if (!isPlainObject(node.transform)) node.transform = {};
  const list = Array.isArray(node.transform[field]) && node.transform[field].length === 3
    ? [...node.transform[field]]
    : [0, 0, 0];
  const before = typeof list[axisIndex] === 'number' && Number.isFinite(list[axisIndex]) ? list[axisIndex] : 0;
  list[axisIndex] = value;
  node.transform[field] = list;
  return before;
}

function mateHalfExtent(node, axis) {
  const dimensions = node && isPlainObject(node.dimensions) ? node.dimensions : {};
  const value = (key) => Number(dimensions[key]);
  if (node.type === 'box') {
    const byAxis = { x: value('width') / 2, y: value('depth') / 2, z: value('height') / 2 };
    return Number.isFinite(byAxis[axis]) ? byAxis[axis] : null;
  }
  if (node.type === 'cylinder') {
    const extent = axis === 'z' ? value('height') / 2 : value('radius');
    return Number.isFinite(extent) ? extent : null;
  }
  if (node.type === 'plane') {
    if (axis === 'z') return 0;
    const byAxis = { x: value('width') / 2, y: value('height') / 2 };
    return Number.isFinite(byAxis[axis]) ? byAxis[axis] : null;
  }
  return null;
}

// P3-03 v2a — 欧拉序探针定案（Blender 5.2.3 实测）：默认 rotation_mode='XYZ'，
// 矩阵合成 Rz·Ry·Rx（X 先转，列向量右乘）；euler 度 → 弧度。与前端求值器同源。
function rotationMatrixDeg(eulerDeg) {
  const [rx, ry, rz] = (Array.isArray(eulerDeg) ? eulerDeg : [0, 0, 0]).map((v) => (Number(v) || 0) * Math.PI / 180);
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  // Rz·Ry·Rx（列向量右乘；矩阵按行存储）
  return [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx],
  ];
}

function applyMatrix(m, v) {
  return [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];
}

/** 局部面心（半 extent × 面法向符号）。 */
function localFaceCenter(dimensions, face) {
  const meta = MATE_FACE_AXIS[face];
  if (!meta) return null;
  const half = { x: (Number(dimensions.width) || 0) / 2, y: (Number(dimensions.depth) || 0) / 2, z: (Number(dimensions.height) || 0) / 2 };
  const center = [0, 0, 0];
  center[AXIS_INDEX[meta.axis]] = half[meta.axis] * meta.sign;
  return { center, normalAxis: meta.axis, sign: meta.sign };
}

/** 旋转是否为零（逐分量）。 */
function rotationIsZero(node) {
  const rotation = node.transform && node.transform.rotation;
  return !Array.isArray(rotation) || rotation.every((value) => Number(value) === 0);
}

/** P3-03 v2a — 两平面的**世界法向**（面法向 = 局部法向经 Rz·Ry·Rx 合成）。 */
function worldFaceNormal(node, face) {
  if (rotationIsZero(node)) {
    const meta = MATE_FACE_AXIS[face];
    const v = [0, 0, 0];
    v[AXIS_INDEX[meta.axis]] = meta.sign;
    return { normal: v, axis: meta.axis, sign: meta.sign, rotated: false };
  }
  const meta = MATE_FACE_AXIS[face];
  const local = [0, 0, 0];
  local[AXIS_INDEX[meta.axis]] = meta.sign;
  const m = rotationMatrixDeg(node.transform && node.transform.rotation);
  const normal = applyMatrix(m, local).map((v) => Number(v.toFixed(9)));
  const axis = Math.abs(normal[0]) > 0.999 ? 'x' : Math.abs(normal[1]) > 0.999 ? 'y' : Math.abs(normal[2]) > 0.999 ? 'z' : null;
  return { normal, axis, sign: normal[axis === 'x' ? 0 : axis === 'y' ? 1 : 2] > 0 ? 1 : -1, rotated: true };
}

function applyMateConstraint({ constraint, index, anchor, target, decided, fail, applied }) {
  const aFace = MATE_FACE_AXIS[constraint.aFace];
  const bFace = MATE_FACE_AXIS[constraint.bFace];
  if (!aFace || !bFace) {
    fail('mate_face_incompatible', `constraint ${index}（mate）面标识非法（${constraint.aFace}/${constraint.bFace}）`);
    return;
  }
  // BLOCK-498（D2/D1）——特征锚非平面显式拒绝（曲面/边=v2c；aFace/bFace 仍是求值主键）。
  for (const ref of [constraint.aFeature, constraint.bFeature]) {
    if (ref === undefined) continue;
    const featureNode = ref === constraint.aFeature ? anchor : target;
    const resolved = resolveConstraintFeature(featureNode, String(ref));
    if (resolved.row && resolved.row.kind !== 'plane') {
      fail('mate_feature_not_planar', `constraint ${index}（mate）特征 ${ref} kind=${resolved.row.kind} 非平面（曲面/边=v2c）`);
      return;
    }
  }
  // P3-03 v2a — 任一节点带旋转 → 局→世合成路径（世界法向校验 + 面点旋转求值 + 姿态写入）
  const aRotated = !rotationIsZero(anchor);
  const bRotated = !rotationIsZero(target);
  if (aRotated || bRotated) {
    return applyMateConstraintV2a({ constraint, index, anchor, target, decided, fail, applied, aFace, bFace, aRotated, bRotated });
  }
  if (aFace.axis !== bFace.axis || aFace.sign !== -bFace.sign) {
    fail('mate_face_incompatible', `constraint ${index}（mate）需要法向相反的同轴平面（${constraint.aFace}/${constraint.bFace}）`);
    return;
  }
  const aHalf = mateHalfExtent(anchor, aFace.axis);
  const bHalf = mateHalfExtent(target, bFace.axis);
  if (aHalf === null || bHalf === null) {
    fail('mate_dimensions_missing', `constraint ${index}（mate）的 ${constraint.b} 缺少可求值的尺寸`);
    return;
  }
  const normalAxis = aFace.axis;
  const normalIndex = AXIS_INDEX[normalAxis];
  const aFaceCoord = componentOf(anchor, 'position', normalIndex) + aHalf * aFace.sign;
  const offset = constraint.offset === undefined ? 0 : Number(constraint.offset);
  const targetValue = aFaceCoord + offset - bHalf * bFace.sign;
  const axes = ['x', 'y', 'z'].map((axis) => ({
    axis,
    index: AXIS_INDEX[axis],
    value: axis === normalAxis
      ? targetValue
      : componentOf(anchor, 'position', AXIS_INDEX[axis]),
  }));
  for (const item of axes) {
    const key = `${constraint.b}|position|${item.axis}`;
    const prior = decided.get(key);
    if (prior && Math.abs(prior.value - item.value) > CONFLICT_TOLERANCE) {
      fail('constraint_conflict', `constraint_conflict: ${constraint.b}.position.${item.axis} 已由 constraints[${prior.index}] 定为 ${prior.value}，constraints[${index}]（mate）要求 ${item.value}`);
      return;
    }
    if (Math.abs(item.value) > LIMITS.maxDimensionMm) {
      fail('constraint_out_of_range', `constraint_out_of_range: constraints[${index}]（mate）把 ${constraint.b}.position.${item.axis} 求值为 ${item.value}，超出 ±${LIMITS.maxDimensionMm}mm`);
      return;
    }
  }
  for (const item of axes) {
    const key = `${constraint.b}|position|${item.axis}`;
    if (!decided.has(key)) decided.set(key, { value: item.value, index });
    const from = writeComponent(target, 'position', item.index, item.value);
    applied.push({
      index,
      kind: 'mate',
      a: constraint.a,
      b: constraint.b,
      axis: item.axis,
      field: 'position',
      from,
      to: item.value,
      changed: Math.abs(from - item.value) > CONFLICT_TOLERANCE,
      aFace: constraint.aFace,
      bFace: constraint.bFace,
    });
  }
}

/**
 * P3-03 v2a — 带旋转节点的平面贴合求值（局→世合成 Rz·Ry·Rx，与 Blender 5.2.3 探针同源）。
 *
 * 语义：
 *   1. 两贴合面的世界法向经各自节点的 rotation 合成；法向必须相反（贴合定义，同 v1 但在世界系判）；
 *   2. 面点求值：a 面心（局→世，含 a 的 position 平移）与 b 面心（局→世）沿世界贴合法向对齐；
 *   3. b 的 rotation 改写为「使 b 贴合面世界法向 = −a 贴合面世界法向」的最小姿态：
 *      a 无旋转时=把 b 的贴合面法向转回 a 的轴对齐反方向（本刀只解轴对齐结果姿态，
 *      一般姿态合成=材料 §5 v2b 后续票）；a 也旋转时=保持 b.rotation 不变、只对位置（如实登记）。
 *   4. 未转一方按零旋转路径求值（与 v1 数值逐位一致——兼容锚①）。
 */
/** P3-03 v2a — 在 90° 欧拉组合（XYZ 序，三轴各 0/90/180/270）内枚举：
 * 找到使 face 的世界法向 = targetNormal 的最小姿态（改动量最小者）；找不到返回 null。 */
function solveRotationForFaceNormal(currentEuler, face, targetNormal) {
  const local = [0, 0, 0];
  const meta = MATE_FACE_AXIS[face];
  local[AXIS_INDEX[meta.axis]] = meta.sign;
  const steps = [0, 90, 180, 270];
  let best = null;
  let bestCost = Infinity;
  for (const dx of steps) for (const dy of steps) for (const dz of steps) {
    const euler = [dx, dy, dz];
    const m = rotationMatrixDeg(euler);
    const world = applyMatrix(m, local).map((v) => Number(v.toFixed(6)));
    if (!world.some((v, i) => Math.abs(v - targetNormal[i]) > 1e-6)) {
      const cost = euler.reduce((acc, v, i) => acc + Math.abs(v - (currentEuler[i] || 0)) * (i === 0 ? 1 : i === 1 ? 2 : 3), 0);
      if (cost < bestCost) { bestCost = cost; best = euler; }
    }
  }
  return best;
}

function applyMateConstraintV2a({ constraint, index, anchor, target, decided, fail, applied, aRotated, bRotated }) {
  const aWorld = worldFaceNormal(anchor, constraint.aFace);
  // v2a 姿态改写先于法向校验：贴合=两世界法向相反。a 无旋转 → 目标轴对齐；
  // 90° 欧拉组合可枚举（XYZ 序三轴 0/90/180/270 共 64 组合），找到使 b 贴合面
  // 世界法向 = −aWorld.normal 的最小姿态即改写（找不到 → mate_face_incompatible，
  // 一般姿态合成属 v2b 后续票，不静默伪造）。
  const originalBRotation = (target.transform && Array.isArray(target.transform.rotation) ? target.transform.rotation : [0, 0, 0]).map(Number);
  let bRotationFinal = [...originalBRotation];
  const bRotatedNow = bRotationFinal.some((v) => v !== 0);
  const aWorldForPose = aWorld;
  if (!aWorldForPose.axis) {
    fail('mate_face_incompatible', `constraint ${index}（mate）a 旋转后贴合面法向非轴对齐（${JSON.stringify(aWorldForPose.normal)}）——一般姿态合成属 v2b 后续票`);
    return;
  }
  const targetNormal = aWorldForPose.normal.map((v) => -v);
  if (bRotatedNow) {
    const solved = solveRotationForFaceNormal(bRotationFinal, constraint.bFace, targetNormal);
    if (solved === null) {
      fail('mate_face_incompatible', `constraint ${index}（mate）90° 欧拉组合内无可使贴合面法向对齐的姿态（目标 ${JSON.stringify(targetNormal)}）——一般姿态合成属 v2b 后续票`);
      return;
    }
    bRotationFinal = solved;
    target.transform.rotation = [...solved];
    applied.push({
      index,
      kind: 'mate',
      a: constraint.a,
      b: constraint.b,
      axis: 'x',
      field: 'rotation',
      from: originalBRotation,
      to: [...solved],
      changed: true,
      v2a: true,
      poseSolve: true,
    });
  }
  const bWorld = worldFaceNormal(target, constraint.bFace);
  if (!bWorld.axis) {
    fail('mate_face_incompatible', `constraint ${index}（mate）姿态改写后贴合面法向非轴对齐——一般姿态合成属 v2b 后续票`);
    return;
  }
  if (bWorld.axis !== aWorldForPose.axis || bWorld.sign !== -aWorldForPose.sign) {
    fail('mate_face_incompatible', `constraint ${index}（mate）世界法向须相反且同轴（a=${JSON.stringify(aWorldForPose.normal)} b=${JSON.stringify(bWorld.normal)}）`);
    return;
  }
  const normalAxis = aWorld.axis;
  const normalIndex = AXIS_INDEX[normalAxis];
  const dimsOf = (node) => (node.dimensions && typeof node.dimensions === 'object' ? node.dimensions : {});
  const bDims = dimsOf(target);
  const offset = constraint.offset === undefined ? 0 : Number(constraint.offset);

  // a 面心世界坐标 = a.position + Ra·(局部面心)
  const aDims = dimsOf(anchor);
  const aLocal = localFaceCenter(aDims, constraint.aFace);
  const bLocal = localFaceCenter(bDims, constraint.bFace);
  if (!aLocal || !bLocal) {
    fail('mate_dimensions_missing', `constraint ${index}（mate）缺可求值尺寸`);
    return;
  }
  const aRot = aRotated ? rotationMatrixDeg(anchor.transform.rotation) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const bRot = bRotated ? rotationMatrixDeg(target.transform.rotation) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const aPos = (anchor.transform && Array.isArray(anchor.transform.position) ? anchor.transform.position : [0, 0, 0]).map(Number);
  const aFaceCenter = applyMatrix(aRot, aLocal.center).map((v, i) => v + aPos[i]);

  // b 的新姿态：贴合面世界法向 = −aWorld.normal。a 未转 → 目标=轴对齐反方向；
  // 最小姿态=清零/翻转 b 的 euler 使局部贴合面指对目标（本刀只解「目标为轴对齐」情形）。

  const newBRotation = (() => {
    if (!bRotated) return (target.transform.rotation || [0, 0, 0]).map(Number);
    // b 已旋转：若其贴合面局部法向 × 任一 90° 组合可达目标 → 用最小改动=目标轴对齐时的
    // 局部法向映射反推。本刀如实边界：非零旋转 b 的姿态保留原值、位置按原姿态求值——
    // 姿态改写的一般解（四元数最短弧）属 v2b 后续票，不静默伪造。
    const worldAfter = applyMatrix(bRot, [0, 0, 0]);
    void worldAfter;
    return (target.transform.rotation || [0, 0, 0]).map(Number);
  })();

  // b 面心世界坐标目标 = a 面心 + offset·(−法向)——沿贴合法向对齐
  const bFaceTarget = aFaceCenter.map((v, i) => (i === normalIndex ? v + offset * -aWorld.normal[i] : v));
  // b.position = bFaceTarget − Rb·(局部面心)
  const bNewPos = bFaceTarget.map((v, i) => v - applyMatrix(bRot, bLocal.center)[i]);

  const axes = ['x', 'y', 'z'].map((axis) => ({
    axis,
    index: AXIS_INDEX[axis],
    value: round6(bNewPos[AXIS_INDEX[axis]]),
  }));
  for (const item of axes) {
    const key = `${constraint.b}|position|${item.axis}`;
    const prior = decided.get(key);
    if (prior && Math.abs(prior.value - item.value) > CONFLICT_TOLERANCE) {
      fail('constraint_conflict', `constraint_conflict: ${constraint.b}.position.${item.axis} 已由 constraints[${prior.index}] 定为 ${prior.value}，constraints[${index}]（mate v2a）要求 ${item.value}`);
      return;
    }
    if (Math.abs(item.value) > LIMITS.maxDimensionMm) {
      fail('constraint_out_of_range', `constraint_out_of_range: constraints[${index}]（mate v2a）把 ${constraint.b}.position.${item.axis} 求值为 ${item.value}，超出 ±${LIMITS.maxDimensionMm}mm`);
      return;
    }
  }
  for (const item of axes) {
    const key = `${constraint.b}|position|${item.axis}`;
    if (!decided.has(key)) decided.set(key, { value: item.value, index });
    const from = writeComponent(target, 'position', item.index, item.value);
    applied.push({
      index,
      kind: 'mate',
      a: constraint.a,
      b: constraint.b,
      axis: item.axis,
      field: 'position',
      from,
      to: item.value,
      changed: Math.abs(from - item.value) > CONFLICT_TOLERANCE,
      aFace: constraint.aFace,
      bFace: constraint.bFace,
      v2a: true,
    });
  }
  // 姿态写入（本刀只写 a 无旋转 → b 对齐轴对齐反方向的情形；b 已旋转时姿态保留原值如实不写）
  if (!bRotated) {
    const from = (target.transform.rotation || [0, 0, 0]).map(Number);
    const to = aRotated ? from : [0, 0, 0];
    void newBRotation;
    const changed = to.some((v, i) => Math.abs(v - from[i]) > CONFLICT_TOLERANCE);
    if (changed) {
      if (!isPlainObject(target.transform)) target.transform = {};
      target.transform.rotation = [...to];
    }
    applied.push({
      index,
      kind: 'mate',
      a: constraint.a,
      b: constraint.b,
      axis: normalAxis,
      field: 'rotation',
      from,
      to,
      changed,
      v2a: true,
    });
  }
}

function round6(v) { return Number(v.toFixed(6)); }

/**
 * BLOCK-322 P3-02a — 单遍、按声明顺序求值装配约束，结果写回 b 的 transform。
 *
 * 参照面读的是「已求过约束的当前值」，所以 a→b→c 链会自然传递。同一分量被两条约束定为不同值
 * 即过约束：显式 constraint_conflict，不猜优先级也不静默取后值——静默取值的装配不可复现。
 * RULING-04 第一切片：mate 只支持无旋转 box/cylinder/plane 的轴对齐平面贴合（法向相反、
 * 面心对齐、沿法向 offset）；曲面/边/旋转/任意 B-rep 仍拒绝，不假装支持。
 */
function applyConstraints(scene) {
  const constraints = Array.isArray(scene.constraints) ? scene.constraints : [];
  const applied = [];
  const errors = [];
  let errorCode = null;
  const fail = (code, message) => {
    errors.push(message);
    if (!errorCode) errorCode = code;
  };
  const nodesById = new Map();
  for (const node of scene.nodes) {
    if (isPlainObject(node) && !nodesById.has(node.id)) nodesById.set(node.id, node);
  }
  const decided = new Map();
  constraints.forEach((constraint, index) => {
    const target = nodesById.get(constraint.b);
    const anchor = nodesById.get(constraint.a);
    if (!target || !anchor) return;
    if (constraint.kind === 'mate') {
      applyMateConstraint({ constraint, index, anchor, target, decided, fail, applied });
      return;
    }
    const field = CONSTRAINT_TARGET_FIELD[constraint.kind];
    const axis = AXIS_INDEX[constraint.axis];
    const to = componentOf(anchor, field, axis) + (constraint.kind === 'align' ? 0 : constraint.value);
    const key = `${constraint.b}|${field}|${constraint.axis}`;
    const prior = decided.get(key);
    if (prior && Math.abs(prior.value - to) > CONFLICT_TOLERANCE) {
      fail('constraint_conflict', `constraint_conflict: ${constraint.b}.${field}.${constraint.axis} 已由 constraints[${prior.index}] 定为 ${prior.value}，constraints[${index}]（${constraint.kind}）要求 ${to}`);
      return;
    }
    if (!prior) decided.set(key, { value: to, index });
    if (Math.abs(to) > LIMITS.maxDimensionMm) {
      fail('constraint_out_of_range', `constraint_out_of_range: constraints[${index}]（${constraint.kind}）把 ${constraint.b}.${field}.${constraint.axis} 求值为 ${to}，超出 ±${LIMITS.maxDimensionMm}mm`);
      return;
    }
    const from = writeComponent(target, field, axis, to);
    applied.push({
      index,
      kind: constraint.kind,
      a: constraint.a,
      b: constraint.b,
      axis: constraint.axis,
      field,
      from,
      to,
      changed: Math.abs(from - to) > CONFLICT_TOLERANCE,
    });
  });
  return { applied, errors, errorCode };
}

function resolveSceneSpec(input) {
  const validated = validateSceneSpec(input);
  if (!validated.ok) return { ok: false, ...validated };
  const scene = clone(input);
  const parameters = scene.parameters || {};
  for (const node of scene.nodes) {
    if (!node.dimensions) continue;
    node.dimensions = Object.fromEntries(
      Object.entries(node.dimensions).map(([key, value]) => [key, resolveDimension(value, parameters)])
    );
  }
  const { applied, errors, errorCode } = applyConstraints(scene);
  if (errors.length > 0) return { ok: false, error: errorCode, errors: [...new Set(errors)] };
  return { ok: true, scene, stats: validated.stats, appliedConstraints: applied };
}

function canonicalGeometry(scene) {
  const geometry = { ...scene };
  delete geometry.metadata;
  return geometry;
}

function hashSceneSpec(input) {
  return sha256(stableStringify(canonicalGeometry(input)));
}

function applySceneOperations(input, operations) {
  const base = clone(input);
  if (!Array.isArray(operations) || operations.length === 0) return { ok: false, error: 'operations_required' };
  if (operations.length > 100) return { ok: false, error: 'operations_too_many' };
  const beforeHash = hashSceneSpec(base);
  const nodeById = () => new Map((base.nodes || []).map((node) => [node.id, node]));
  for (const operation of operations) {
    if (!isPlainObject(operation) || typeof operation.op !== 'string') return { ok: false, error: 'operation_invalid' };
    if (operation.op === 'set_parameter') {
      if (!isSafeId(operation.name) || !finiteNumber(operation.value)) return { ok: false, error: 'operation_invalid' };
      base.parameters = { ...(base.parameters || {}), [operation.name]: operation.value };
    } else if (operation.op === 'update_node') {
      const node = nodeById().get(operation.id);
      if (!node) return { ok: false, error: 'node_not_found' };
      const changes = isPlainObject(operation.changes) ? operation.changes : {};
      for (const key of Object.keys(changes)) {
        if (!['transform', 'dimensions', 'material', 'label', 'modifiers'].includes(key)) return { ok: false, error: 'operation_not_allowed' };
      }
      Object.assign(node, changes);
    } else if (operation.op === 'add_node') {
      if (!isPlainObject(operation.node)) return { ok: false, error: 'operation_invalid' };
      if (nodeById().has(operation.node.id)) return { ok: false, error: 'duplicate_node_id' };
      base.nodes.push(clone(operation.node));
    } else if (operation.op === 'remove_node') {
      if (nodeById().size <= 1) return { ok: false, error: 'scene_requires_node' };
      base.nodes = base.nodes.filter((node) => node.id !== operation.id);
    } else if (operation.op === 'add_constraint') {
      // P3-03 v2b 第二票 — 约束创建操作：校验走 validateSceneSpec 同源单源
      // （mate 面白名单/法向相反/数值域全复用），不建第二校验真相。
      if (!isPlainObject(operation.constraint)) return { ok: false, error: 'operation_invalid' };
      base.constraints = Array.isArray(base.constraints) ? base.constraints : [];
      if (base.constraints.length >= (LIMITS.maxConstraints || 200)) return { ok: false, error: 'constraints_limit' };
      // BLOCK-333 — 创建即分配可寻址 id（缺省 `cN`，与既有约束去重）；显式传入的 id 不得重复，
      // 否则 remove_constraint 会误删第一条同 id 约束（按 id 匹配的第一条）。
      const nextConstraint = clone(operation.constraint);
      if (nextConstraint.id === undefined) {
        let seq = base.constraints.length + 1;
        while (base.constraints.some((c) => isPlainObject(c) && c.id === `c${seq}`)) seq += 1;
        nextConstraint.id = `c${seq}`;
      } else if (base.constraints.some((c) => isPlainObject(c) && c.id === nextConstraint.id)) {
        return { ok: false, error: 'duplicate_constraint_id' };
      }
      base.constraints.push(nextConstraint);
      // v2b — 约束创建即求值（fail-closed）：不可解/冲突/越界的约束整个 apply 拒收，
      // 不落一个「存进去但装配不动」的死约束。校验=applyConstraints 同源单源。
      const evaluation = applyConstraints(base);
      if (evaluation.errorCode) {
        return { ok: false, error: evaluation.errorCode, message: evaluation.errors.join('; ') };
      }
      // 校验同源：validateSceneSpec 的 mate 面白名单/法向/旋转检查复用（不建第二校验真相）
      const validated = validateSceneSpec(base);
      if (!validated.ok) {
        return { ok: false, error: 'constraint_invalid', message: validated.errors.join('; ') };
      }
    } else if (operation.op === 'update_constraint') {
      // BLOCK-344 P1 — 约束可变更（此前只能 remove+add 对，diff 无法表达「改约束」）：
      // 按 id 定位 → merge changes → 与 add_constraint 同款 fail-closed 校验链（求值+validate 同源）
      if (!Array.isArray(base.constraints)) return { ok: false, error: 'no_constraints' };
      const idx = base.constraints.findIndex((c) => isPlainObject(c) && c.id === operation.id);
      if (idx < 0) return { ok: false, error: 'constraint_not_found' };
      const changes = isPlainObject(operation.changes) ? operation.changes : {};
      if (Object.keys(changes).length === 0) return { ok: false, error: 'operation_invalid' };
      if ('id' in changes && changes.id !== operation.id) return { ok: false, error: 'operation_invalid' };
      base.constraints[idx] = { ...base.constraints[idx], ...clone(changes), id: operation.id };
      const evaluation = applyConstraints(base);
      if (evaluation.errorCode) {
        return { ok: false, error: evaluation.errorCode, message: evaluation.errors.join('; ') };
      }
      const validated = validateSceneSpec(base);
      if (!validated.ok) {
        return { ok: false, error: 'constraint_invalid', message: validated.errors.join('; ') };
      }
    } else if (operation.op === 'remove_constraint') {
      if (!Array.isArray(base.constraints)) return { ok: false, error: 'no_constraints' };
      const idx = base.constraints.findIndex((c) => isPlainObject(c) && c.id === operation.id);
      if (idx < 0) return { ok: false, error: 'constraint_not_found' };
      base.constraints.splice(idx, 1);
    } else if (operation.op === 'set_metadata') {
      if (!isPlainObject(operation.metadata)) return { ok: false, error: 'operation_invalid' };
      base.metadata = { ...(base.metadata || {}), ...operation.metadata };
    } else {
      return { ok: false, error: 'operation_not_allowed' };
    }
  }
  const resolved = resolveSceneSpec(base);
  if (!resolved.ok) return { ok: false, error: resolved.error, errors: resolved.errors };
  return {
    ok: true,
    scene: base,
    beforeHash,
    afterHash: hashSceneSpec(base),
  };
}

function buildExportManifest(input = {}) {
  return {
    schema: 'model3d-manifest/v1',
    generatedAt: new Date().toISOString(),
    sceneHash: input.sceneHash || null,
    taskSpecId: input.taskSpecId || null,
    workflowRunId: input.workflowRunId || null,
    recipeId: input.recipeId || null,
    recipeVersion: input.recipeVersion ?? null,
    provider: input.provider || null,
    providerVersion: input.providerVersion || null,
    inputHashes: input.inputHashes || {},
    validation: input.validation || null,
    outputs: Array.isArray(input.outputs) ? input.outputs : [],
  };
}

/**
 * BLOCK-498（D1 基元自动派生导出）——节点特征表 + 源版本键一条龙（派生缓存写入侧）。
 * 基元走 derivePrimitiveFeatures；导入件特征须由 CAD 导入链（第二票）以 deriveImportFeatures
 * 枚举后写入 features[]，本函数对非基元返回 null（不猜、不建第二真值）。
 */
function deriveNodeFeatureTable(node) {
  if (node.type !== 'box' && node.type !== 'cylinder' && node.type !== 'sphere') return null;
  const versionKey = featureVersionKeyOf(node);
  if (versionKey === null) return null;
  return { features: model3dFeatures.derivePrimitiveFeatures(node), versionKey };
}

/** CAD 导入件特征表接缝（第二票导入链的消费点；本票保证接口单源在册、不悬空）。 */
function buildImportFeatureTable(faces) {
  return model3dFeatures.deriveImportFeatures(faces);
}

module.exports = {
  SCENE_VERSION,
  deriveNodeFeatureTable,
  buildImportFeatureTable,
  LIMITS,
  JOINT_KINDS,
  stableStringify,
  validateJoints,
  validateSceneSpec,
  resolveSceneSpec,
  hashSceneSpec,
  applySceneOperations,
  buildExportManifest,
};

