# @petri/std

无依赖基础原语（`core/packages/**` 最底层共享包）。

## 模块

- `atomic-file.js`：登记表原子写单源（同目录 pid 临时名 + 可选 chmod + rename；`atomicWriteJson(file, value, opts)`）。
- `is-plain-object.js`：`isPlainObject(value)` 单源（非 null 对象且非数组；保持跨 realm 宽容语义）。

旧路径 `core/shared-backend/atomic-file.js` 保留薄 re-export 兼容；新代码直接引用本包。

G0 永久 maintained · G1 进行中（六序按令推进）。
