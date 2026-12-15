# @petri/shared-pack-assets

Pack 资产路径安全判定与 MIME 映射共享单源（后端贡献投影与 Electron `petri-pack://` handler 共用）。

## 导出

- `normalizePackEntry(entry)`：词法归一 pack 相对 entry；绝对路径/盘符/协议/`..`/NUL 一律拒绝。
- `resolvePackAssetPath(packRoot, entry)`：真实文件/realpath containment 校验，返回 `{ filePath, size }` 或 `null`。
- `mimeForPackAsset(filePath)` / `MIME_BY_EXT`：扩展名 MIME 映射（未知回退 `application/octet-stream`）。

G0 永久 maintained · G1 进行中（六序按令推进）。
