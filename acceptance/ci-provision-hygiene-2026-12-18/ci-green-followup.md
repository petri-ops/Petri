# CI 复验全绿（CI-PROVISION-HYGIENE-2026-12-18 收口后补记）

- 用户授权：「你直接传了呗 又不是不可以 ssh aliyun」→ 4 仓镜像由 Agent 经 ssh aliyun 上传（owner 授权的外部动作）。
- 4 个 tarball 上传 `aliyun:/var/www/petri-kernel/`，远端与本地 sha256 一致：
  - `packages-8184f446b3230e72d030e065b383749d2d52230d.tar.gz`（copilot-ui）sha256 `02505b85384642a662238119c0dda130f173b961c5a9b2de7786ae6490105901`
  - `packages-fbfd9797a89caf3b0cec2b4a5d82ea62653478d7.tar.gz`（shell-kit）sha256 `7c782756480a0e5e9a1517301972f4560b621931163baddf53ac42e593cc7304`
  - `packages-d860f09ab3be2d6b822e336ac0b7b2e834fd3599.tar.gz`（pack-kit）sha256 `4b9405bc99285e35b4679cf697433bd2fcbea7578377daa1df667ad4ed67b066`
  - `packages-ef52271fd666a2390a4bc513d0137d96672d288b.tar.gz`（skill-kit）sha256 `bf928ca3bf52d9e52636686ab3b104b67496e105da6e9d81f6d635c4780ef261`
- `gh run rerun 50449817379 --failed` → attempt 2 **conclusion=success**；全部步骤绿：provision 7 仓 / static gates（含 hygiene:check、quality:lint）/ platform regressions / impact-map 契约 / Phase7 harness / frontend check + build SPA。
- 证据：`ci-run-success.json`（attempt=2 / conclusion=success / headSha=8b0b05020）。
