# 旧版本许可补救 Runbook（新版本发布后由用户执行）

适用范围：发布双版本（online/offline）、GPL 可选 grammar 包、GPL 可选 CAD / 3D 渲染器包与许可
履约链的**新版本（如 `v0.1.6`）已完成 Release 且验证通过后**，由仓库所有者手工执行的旧版本
补救动作（设计见 `docs/superpowers/specs/2026-12-24-release-variants-grammar-licensing-design.md`
§5.5 D / §8 与 `docs/superpowers/specs/2026-12-29-gpl-optional-cad-3d-renderers-design.md` §5.5）。

> 本文命令**不自动执行**，请逐节确认后手工运行。所有下载/删除动作均不可逆或影响旧客户端，
> 先完成 §1 验证再执行 §2/§3。

## 0. 前置变量与权限

```bash
export NEW_VERSION=0.1.6   # ← 换成刚发布的新版本（与 tag v<NEW_VERSION> 一致，无 v 前缀；
                           #   npm core/GPL 包内容零变化时复用线上 latest，实际版本见 §1.3 NPM_VER）
export REPO=bhxch/vviewer
```

- GitHub 权限：`gh auth status` 显示对 `bhxch/vviewer` 有 `repo` 权限（删除 Release）。
- npm 权限：`npm whoami` 为 `@bhxch` scope 下有发布/维护权限的账号；账号开启 2FA 时
  `npm deprecate` 可加 `--otp=<6位码>`，或直接走 §2.3 网页 UI 后备路径。
- 工具：`gh`、`npm`、`node`、`unzip`、`tar`、`zstd`（解包核对用）。

> **未实跑提示**：本批发布编排（release / vscode-build / grammar / pages 等 workflow）
> 尚未在真实 GitHub Actions runner 上完成一次矩阵实跑；首次 tag 发布前请先做一次
> dry-run 演练（至少核对 macOS arm64 与 Windows 桌面打包、offline 全量 setup-grammars
> 的磁盘/时长、Release 资产矩阵与体积硬门），再执行 §2/§3 的不可逆补救动作。

## 1. 删除旧 Release 前的验证清单

**未全部通过前不要执行 §2/§3 的删除/弃用命令。**

### 1.1 新 Release 资产矩阵齐全（23 个）

```bash
node tools/release-assets/plan-release-assets.mjs --version "$NEW_VERSION"
gh release view "v${NEW_VERSION}" -R "$REPO" --json assets --jq '.assets[].name' | sort
```

期望资产（`<ver>` = `$NEW_VERSION`；分类 core 11 / offline 8 / gpl 2 / gpl-source 2）：

- core：
  - `vviewer-linux-x86_64`
  - `libvviewer-grammars-linux-x86_64.so`
  - `vviewer-web-dist.zip`
  - `vviewer-vscode-<ver>.vsix`
  - `grammar-wasm-core.tar.zst`
  - `vviewer-rust-licenses-<ver>.tar.zst`
  - `VViewer_<ver>_amd64.deb`
  - `VViewer_<ver>_amd64.AppImage`
  - `VViewer_<ver>_aarch64.dmg`
  - `VViewer_<ver>_x64.dmg`
  - `VViewer_<ver>_x64-setup.exe`
- offline：
  - `vviewer-offline-linux-x86_64.tar.zst`
  - `vviewer-web-dist-offline.zip`
  - `vviewer-vscode-offline-<ver>.vsix`
  - `VViewer_<ver>_offline_amd64.deb`
  - `VViewer_<ver>_offline_amd64.AppImage`
  - `VViewer_<ver>_offline_aarch64.dmg`
  - `VViewer_<ver>_offline_x64.dmg`
  - `VViewer_<ver>_offline_x64-setup.exe`
- gpl / gpl-source：
  - `vviewer-grammars-gpl-<ver>.tar.zst`
  - `vviewer-grammars-gpl-source-<ver>.tar.zst`
  - `vviewer-gpl-renderers-<ver>.tar.zst`
  - `vviewer-gpl-renderers-source-<ver>.tar.zst`

核对项：

- [ ] release workflow 全绿（含 `grammar`/`grammar-assets`/`gpl-renderers`/`rust-licenses`/
      `web` online+offline/`server`/`grammar-lib`/`desktop` 10 个安装包/`vscode`（reusable
      `vscode-build`）/`publish-npm`/`publish-gpl-renderers`/`publish-packages`/
      `publish-openvsx`/`publish-marketplace`/`release`）。
- [ ] （建议）首次发布前已完成一次真实 Actions dry-run 演练（见 §0 未实跑提示）。
- [ ] 资产列表与期望逐一吻合，**无旧 `grammar-wasm.tar.zst`**（替代为
      `grammar-wasm-core.tar.zst`），无缺失、无重名、版本号与 tag 一致。
- [ ] 发布硬门 `check-release-gates` 已在 CI 通过（体积与许可硬门：online vsix ≤50 MiB、
      offline vsix ≤500 MiB、web-dist online ≤40 MiB / offline ≤500 MiB（zip 字节）、
      server 主二进制 ≤80 MiB、grammar 库 ≤300 MiB、offline server 单包 ≤600 MiB、
      桌面 online ≤150 MiB/个、offline ≤600 MiB/个、GPL grammar 包 ≤50 MiB、GPL 渲染器
      npm 包 ≤200 MiB / 运行态 tar ≤60 MiB / 源码包 ≤150 MiB、单产物许可目录 ≤10 MiB）。
      注意 offline server 包 / desktop 安装包的 `LICENSES/` 是「offline web licenses（约 3 MiB）
      + rust licenses（约 4.3 MiB）」合并目录，实测余量约 2–3 MiB；dry-run 时务必对合并目录
      实测一次字节（`check-release-gates --license-dir` 会校验）。
- [ ] `vviewer-vscode-<ver>.vsix` 与 `vviewer-vscode-offline-<ver>.vsix` 均在 Release；
      offline vsix 仅 Release 提供（不进 Marketplace / Open VSX）；商店上传 job 仅消费
      online artifact。

### 1.2 新 Release 许可全文与关键资产抽查

下载到临时目录（`$TMPDIR`）抽查，避免污染工作区：

```bash
work=$(mktemp -d)
cd "$work"
base="https://github.com/${REPO}/releases/download/v${NEW_VERSION}"
# 或使用 gh release download "v${NEW_VERSION}" -R "$REPO" --dir "$work" --pattern '...'
```

- [ ] `vviewer-web-dist.zip`（online）：含 `licenses/LICENSE`、`licenses/THIRD_PARTY_NOTICES.md`、
      `licenses/helix/MPL-2.0.txt` + `LICENSE-README.md`、`licenses/js/<pkg>/`（MPL 组件如
      `@paged-media/introspect-wasm` 另含 `SOURCE-NOTICE`）；**不含**
      `grammars/`、`queries/`、`foreign-assets/`、`engines/`；按裁决**不含** `licenses/rust/`
      （web 无 Rust 运行时）。
- [ ] `vviewer-web-dist-offline.zip`（offline）：含 `grammars/manifest.json`（284 core 语言，
      无 gpl/exclude）、`queries/`、`foreign-assets/`、恰好 7 个 `engines/*.mjs`（无
      bytefield）、`licenses/{LICENSE,THIRD_PARTY_NOTICES.md,helix,js,grammars/core/<lang>,foreign,engines}`
      （MPL 组件如 `d2` 引擎 / MPL foreign 包另含 `SOURCE-NOTICE`）；
      **不含** `licenses/rust/`；无 `class=gpl`/`groovy` wasm。
- [ ] `vviewer-offline-linux-x86_64.tar.zst`：解包含 `vviewer`、`libvviewer-grammars.so`（同目录）、
      `web-dist/`、`LICENSES/rust/`（含 js/rust/grammar/helix/foreign/engines 全量）、`README.md`；
      可执行与库同目录启动即宣告 `compute-highlight`。
- [ ] `vviewer-rust-licenses-<ver>.tar.zst`：含 `rust/<crate>/`、`manifest.json`、`README.md`。
- [ ] `vviewer-grammars-gpl-<ver>.tar.zst`：含 `grammars/`、`queries/`、`LICENSES/`、
      `MPL-2.0.txt`、`LICENSE-README.md`、`SOURCE-MANIFEST.json`、`THIRD_PARTY_NOTICES.md`；
      仅 11 个 gpl 语言。
- [ ] `vviewer-grammars-gpl-source-<ver>.tar.zst`：含 `SOURCE/`（11 语言源树 + `BUILDING.md` +
      `queries/` + `package.json`（独立重建依赖声明）+ `packages/vviewer-highlight/package.json` +
      `tools/grammar-builder/{build,gen-sources,gen-licenses,grammar-policy,aliases,canonical-license-map,
      helix-pin,languages.toml,build-list.json}` + `canonical-licenses/` + `shim/cxx-runtime-shim.cc`）、
      `LICENSES/`、`SOURCE-MANIFEST.json`、`SOURCE/MPL-2.0.txt`、`SOURCE/LICENSE-README.md`。
- [ ] `vviewer-gpl-renderers-<ver>.tar.zst`：含 `manifest.json`、`dist/`、`assets/`、`LICENSES/`、
      `THIRD_PARTY_NOTICES.md`、`SOURCE-MANIFEST.json`（不含 `SOURCE/`、`README.md`、
      `package.json`；对应源码见独立 `-source-` 资产与 npm 包内 `SOURCE/`，`README.md`/
      `package.json` 见 npm 包；包内通知指向的 `SOURCE/` 由该源码资产提供）。
- [ ] `vviewer-gpl-renderers-source-<ver>.tar.zst`：含 `SOURCE/`（源码归档/集成快照/构建器源 +
      `SOURCE/BUILDING.md`）、`LICENSES/`、`SOURCE-MANIFEST.json`。
- [ ] `grammar-wasm-core.tar.zst`：含 `grammars/`、`queries/`、`LICENSES/`、`GRAMMAR_LICENSES.md`、
      `THIRD_PARTY_NOTICES.md`、`MPL-2.0.txt`、`LICENSE-README.md`；不含 copyleft。
- [ ] 桌面安装包（10 个）：online 无 `_offline_` 名（不带 grammar 库），offline 含 `_offline_`
      名（附 grammar 库同 sidecar 目录）；安装包资源内含 `licenses/` 与 `licenses/rust/`。
- [ ] vsix 抽查（`unzip -p <file>.vsix extension/package.json` 或 `package.json`）：
      - online：`name` 为 `vviewer-vscode`（ID `bhxch.vviewer-vscode`）、`displayName` `VViewer`；
      - offline：`name` 为 `vviewer-vscode-offline`（ID `bhxch.vviewer-vscode-offline`）、
        `displayName` `VViewer Offline`；`licenses/` 在场、含 core grammar/foreign/engines 许可，
        无 `rust/`；仅 Release 分发。

### 1.3 npm 包与 Pages 已就绪

```bash
VER="$NEW_VERSION"
# 内容零变化时 publish-npm 跳过发布并复用线上 latest 版本（三个口径一致：core 聚合 +
# 全量 + GPL）；故 core 全量/拆分/GPL 的期望版本以实际解析版本 NPM_VER 为准：
# 内容变化时 = $NEW_VERSION；内容未变时 = 线上 latest（= release outputs.version，
# 与 online vsix 注入版本一致）。无权限读 run outputs 时用 npm latest 兜底。
NPM_VER=$(npm view "@bhxch/vviewer-grammars-full" version)
echo "NPM_VER=${NPM_VER}（期望 ${VER}，或内容未变换行 latest 版本；与 release outputs.version 对账）"
npm view "@bhxch/vviewer-grammars-full@${NPM_VER}" version
for i in 1 2 3 4 5 6; do npm view "@bhxch/vviewer-grammars-full-p${i}@${NPM_VER}" version; done
npm view "@bhxch/vviewer-grammars-gpl@${NPM_VER}" version
npm view "@bhxch/vviewer-grammars-gpl@${NPM_VER}" dist.unpackedSize
# GPL 可选 CAD / 3D 渲染器包独立于 core 内容去重门：版本恒等于 tag 版本 $VER（非 NPM_VER）
npm view "@bhxch/vviewer-gpl-renderers@${VER}" version
npm view "@bhxch/vviewer-gpl-renderers@${VER}" dist.unpackedSize
npm view "@bhxch/vviewer-gpl-renderers@${VER}" contentHash
curl -fsI "https://cdn.jsdelivr.net/npm/@bhxch/vviewer-grammars-full-p1@${NPM_VER}/grammars/manifest.json"
```

- [ ] core 全量包 + `p1..p6`（若包数因实际装箱变化，以 `VV_NPM_PACKAGE_COUNT` 为准）+ GPL
      可选包在同一实际版本 `$NPM_VER` 存在且一致：内容变化时 `$NPM_VER == $NEW_VERSION`；
      内容零变化时三者一起复用线上 latest（以 release outputs 的 `version` 为准，与 online
      vsix 注入版本一致）。
- [ ] GPL 可选包为单包、含 `SOURCE/` 与 `SOURCE-MANIFEST.json`，解包 ≤50 MiB。
- [ ] `@bhxch/vviewer-gpl-renderers@$NEW_VERSION` 存在（`publish-gpl-renderers` 独立发布，
      版本恒等于 tag 版本，不随 core 复用 latest）：单包含 `SOURCE/` 与 `SOURCE-MANIFEST.json`，
      `contentHash` 在场，解包 ≤200 MiB。
- [ ] core npm 包内含 `LICENSES/`、`GRAMMAR_LICENSES.md`、`THIRD_PARTY_NOTICES.md`、
      `MPL-2.0.txt`、`LICENSE-README.md`；不含 gpl/exclude。
- [ ] 源码包 `@bhxch/vviewer-*` 新版本随附 `THIRD_PARTY_NOTICES.md`、生成后的 `LICENSES/`
      （如发布链生成）与 `vviewer-highlight` 的 `assets/MPL-2.0.txt`。
- [ ] GitHub Pages 已重新部署为 online 构建并带 `/licenses/`（见 §4）。

### 1.4 文档与链接指向新版本

- [ ] 根 `README.md` 的资产表/体积说明与本 Release 一致；无硬编码旧 Release 下载链接。
- [ ] 工作区/文档内不再引用旧 Release 页 URL（`rg -n 'releases/tag/v0\.1\.(0|3|4|5)' README.md docs`；
      本 runbook 的删除命令与历史说明除外）。
- [ ] 设置中心「关于」节构建信息链（commit / tag / 源码 tree）按当前构建自动派生；旧 tag
      tree 页在本轮删除 Release 后仍可访问（§3 保留 tag）。

### 1.5 GPL 可选 CAD / 3D 渲染器包（首次发布前置与履约核对）

**首次发布前手工前置（一次性；不在仓库内保存任何 npm 凭据）**：

1. **staged 占位认领包名**：按 npm staged publishing 流程，以占位版本（如 `0.0.0-stage`）
   认领 `@bhxch/vviewer-gpl-renderers`（新包 stage 即上线）；**不要**用真实 tag 版本从本地
   发布，否则 OIDC 首次真实发布会撞同版本 `contentHash` 漂移门。
   - [ ] npm 包页可见 `@bhxch/vviewer-gpl-renderers`，唯一版本为占位 `0.0.0-stage`。
2. **配置 Trusted Publisher**：在 npm 包设置配置 Trusted Publisher，绑定仓库 `bhxch/vviewer`、
   workflow 文件 `release.yml`、允许 `npm publish`；注意 Trusted Publisher 存在有效验证窗
   （约 2 天），须在窗内完成首次真实发布，过期需按 npm 侧流程重新建立绑定/重试。
   - [ ] Trusted Publisher 绑定 `bhxch/vviewer` + `release.yml`（允许 `npm publish`）且仍在验证窗内。
3. **首次真实发布**：推 tag 后 `publish-gpl-renderers` job 以 OIDC `--provenance` 发布
   `@bhxch/vviewer-gpl-renderers@<ver>`；未完成上述前置时该 job 显式失败（不静默跳过）。

**许可履约文件（发布后抽查）**：

- [ ] `vviewer-gpl-renderers-<ver>.tar.zst`：`manifest.json`、`dist/`、`assets/viewer/`、
      `LICENSES/`（含 AGPL-3.0-only / GPL-3.0-only / LGPL-2.1-only 规范全文、上游
      LICENSE/NOTICE/CORRESPONDING_SOURCE_NOTICE 与 `LICENSES/README.md`）、
      `THIRD_PARTY_NOTICES.md`、`SOURCE-MANIFEST.json`。
- [ ] `vviewer-gpl-renderers-source-<ver>.tar.zst`：`SOURCE/`（cad-viewer / dwf-viewer /
      libredwg-web / occt-import-js / OCCT 源码归档、`cad-source-snapshots/3.4.2/` 集成快照、
      `build/gpl-renderers-builder/` 构建器源与 `SOURCE/BUILDING.md`）、`LICENSES/`、
      `SOURCE-MANIFEST.json`。
- [ ] npm 包 `@bhxch/vviewer-gpl-renderers@<ver>`：`package.json` 含
      `repository`、`license: "SEE LICENSE IN LICENSES/README.md"` 与 `contentHash`，
      `files` 白名单含 `SOURCE/`，解包 ≤200 MiB。
- [ ] 主分发面隔离：`vviewer-web-dist*.zip` / vsix / 桌面安装包 / offline server 包 /
      Pages / grammar 包不得含 `gpl-renderers`、`assets/viewer/wasm/cad/` 或
      `occt-import-js.wasm`（`web-release-gate` 与 `check-gpl-isolation` 门禁通过）。

**tag 重跑幂等与内容漂移语义**：

- 同 tag 重跑且线上 `contentHash` 与本地 `package.json.contentHash` 一致 →
  `publish-gpl-renderers` 跳过发布（幂等，不重复发布）。
- 同 tag 版本已存在但 `contentHash` 不同 → job 失败（exit 1）：**不得静默覆盖**，必须发新
  tag 重新构建发布；发布前须确保构建确定性（同输入产出同 `contentHash`）。

## 2. npm：deprecate 旧 grammar 包版本（不 unpublish）

受影响包：`@bhxch/vviewer-grammars-full` 及拆分子包 `-p1..-p6`（若历史上发布过其它 `-pN`
一并按同样方式处理）。受影响版本（spec §5.5 D）：`0.0.0-stage`（预发布，逐版本）、`0.0.0`、
`0.1.0`、`0.1.1`、`0.1.2`、`0.1.3`、`0.1.4`、`0.1.5`。

**只做 `npm deprecate`，不要 `npm unpublish`**：超 72h 的版本 npm 不允许撤回，且旧 web/旧
客户端按精确版本钉死 CDN URL——保持可下载才不破坏旧客户端；deprecate 只给安装/查看加警告。

### 2.1 可复制命令（逐包逐版本）

```bash
export NEW_VERSION=0.1.6
MSG="旧版 grammar 包未拆分 copyleft 语言且缺完整许可全文/源码；请改用 @bhxch/vviewer-grammars-full@${NEW_VERSION}（及拆分子包 -p1..p6）的 core 集；copyleft（GPL/AGPL/LGPL/EUPL）语言请改用 @bhxch/vviewer-grammars-gpl@${NEW_VERSION}（含许可全文与对应源码）。"

AFFECTED_VERSIONS=("0.0.0-stage" "0.0.0" "0.1.0" "0.1.1" "0.1.2" "0.1.3" "0.1.4" "0.1.5")
PKGS=("@bhxch/vviewer-grammars-full")
for i in 1 2 3 4 5 6; do PKGS+=("@bhxch/vviewer-grammars-full-p${i}"); done

for pkg in "${PKGS[@]}"; do
  echo "== ${pkg}"
  for v in "${AFFECTED_VERSIONS[@]}"; do
    if npm view "${pkg}@${v}" version >/dev/null 2>&1; then
      npm deprecate "${pkg}@${v}" "${MSG}" || echo "FAILED: ${pkg}@${v}（稍后单独重试）"
    else
      echo "skip（未发布）: ${pkg}@${v}"
    fi
  done
done
```

- 若新版本号不是 `0.1.6`（如后续版本），保持 `AFFECTED_VERSIONS` 为该旧版集合即可；**不要**
  把 `NEW_VERSION` 加进集合。
- 账号启用 2FA 时：`npm deprecate --otp=<6位码> ...`，或先 `npm login --auth-type=web`。
- 若脚本因限速/网络中断，重复执行是幂等的（已 deprecate 会覆盖同消息）。

### 2.2 验证

```bash
NPM_VER=$(npm view "@bhxch/vviewer-grammars-full" version)
# npm view <pkg>@<ver> deprecated 在字段缺失时输出为空且 exit 0——不能靠 `||` 判真，
# 必须捕获输出非空才算已弃用（版本不存在时先跳过）。
is_deprecated() {
  local spec="$1" out
  out=$(npm view "$spec" deprecated 2>/dev/null || true)
  [ -n "${out//[[:space:]]/}" ] && [ "$out" != "undefined" ]
}
for pkg in "${PKGS[@]}"; do
  for v in "${AFFECTED_VERSIONS[@]}"; do
    npm view "${pkg}@${v}" version >/dev/null 2>&1 || continue
    if is_deprecated "${pkg}@${v}"; then
      echo "OK deprecated: ${pkg}@${v}"
    else
      echo "MISSING deprecated: ${pkg}@${v}"
    fi
  done
done
# 确认版本仍存在且新发布版本未被弃用（期望输出 not deprecated ✓）：
npm view @bhxch/vviewer-grammars-full versions --json
if is_deprecated "@bhxch/vviewer-grammars-full@${NPM_VER}"; then
  echo "ERROR: ${NPM_VER} 被弃用"
else
  echo "new version ${NPM_VER} not deprecated ✓"
fi
```

- [ ] `-full` 与所有实际存在的 `-p1..-p6` 的每个受影响版本均输出 `OK deprecated`
      （`MISSING` 项须重跑 §2.1；`npm view ... deprecated` 缺字段时 exit 0，按输出非空判定）。
- [ ] 版本列表未减少（无 unpublish）；新发布版本 `$NPM_VER`（`$NEW_VERSION` 或复用的
      latest 版本）未被弃用。
- [ ] `@bhxch/vviewer-grammars-gpl@$NPM_VER` 正常（新增包无旧版本需 deprecate）。

### 2.3 网页 UI 后备路径（CLI 不可用时）

1. 登录 npmjs.com → 打开各包页面（`@bhxch/vviewer-grammars-full` 与 `-p1..-p6`）→
   **Settings** → **Deprecate**（或版本列表的操作菜单）→ 选择/输入旧版本 → 粘贴 §2.1 的
   `MSG` → 保存。
2. 对每个包重复；逐包确认版本列表出现 deprecated 标记且旧版本仍可下载（只是警告）。
3. 若账号无网页操作权限，用具备维护权限的个人 granular access token 在本地执行 §2.1。

### 2.4 旧 npm 源码包（`@bhxch/vviewer-*`）不 deprecate

旧版本源码包**不做任何弃用**：它们没有 copyleft 问题，仅缺少 MPL 全文；新版本已补
`LICENSES/`、`THIRD_PARTY_NOTICES.md` 与 highlight `assets/MPL-2.0.txt`，随正常发版修复。
无需对旧源码包执行 deprecate/unpublish，也无需补发旧版本。

## 3. GitHub Release：删除旧 Release（保留 tag）

旧 Release 列表（以 §1 验证通过为前提）：`v0.1.0`、`v0.1.3`、`v0.1.4`，以及已被新版本
取代的 `v0.1.5`（如新版本为 `v0.1.6`）。先确认实际存在的 Release：

```bash
gh release list -R bhxch/vviewer
```

### 3.1 可复制命令（**禁止加 `--cleanup-tag`**）

```bash
for tag in v0.1.0 v0.1.3 v0.1.4 v0.1.5; do
  if gh release view "$tag" -R bhxch/vviewer >/dev/null 2>&1; then
    gh release delete "$tag" -R bhxch/vviewer --yes
  else
    echo "skip（无 Release）: $tag"
  fi
done
```

等价逐条命令（与上面同效，**均为 `gh release delete <tag> -R bhxch/vviewer --yes`，
绝不加 `--cleanup-tag`**）：

```bash
gh release delete v0.1.0 -R bhxch/vviewer --yes
gh release delete v0.1.3 -R bhxch/vviewer --yes
gh release delete v0.1.4 -R bhxch/vviewer --yes
# 被新版本取代时（如新版本 v0.1.6）：
gh release delete v0.1.5 -R bhxch/vviewer --yes
```

- **不要加 `--cleanup-tag`**：tag 必须保留——旧 tag 的源码树链接、设置中心「关于」节的
  tag/source tree 链接依赖 tag；删除 Release 只移除 Release 页与资产，不影响 git tag。
- 若 `gh release list` 显示其它旧 tag 的 Release（例如历史遗留 `v0.1.1`/`v0.1.2`），同样用
  `gh release delete <tag> -R bhxch/vviewer --yes` 删除，**不创建** v0.1.1/v0.1.2 补救
  Release，也不向旧 Release 补传 source 资产。
- **已下载副本无法召回**：删除 Release 只停止后续下载分发；已下载副本的许可义务不因删除
  消失，本动作是收紧暴露面的用户裁决。

### 3.2 验证 tag 仍在、tree 页可达

```bash
git ls-remote --tags https://github.com/bhxch/vviewer.git \
  | grep -E 'refs/tags/v0\.1\.(0|3|4|5)$'
gh api repos/bhxch/vviewer/git/ref/tags/v0.1.0 --jq .ref   # 期望 refs/tags/v0.1.0
curl -fsI https://github.com/bhxch/vviewer/tree/v0.1.0 | head -1   # 200/302 可访问
```

- [ ] `v0.1.0`/`v0.1.3`/`v0.1.4`（及被取代的 `v0.1.5`）Release 已不存在（旧 Release 页 404
      属预期）。
- [ ] 所有旧 tag 仍在远端；`https://github.com/bhxch/vviewer/tree/<tag>` 可访问。
- [ ] 新版本 `v$NEW_VERSION` Release 页与 23 个资产可下载（未被误删）。

## 4. 旧 GitHub Pages 说明（无需手工删除）

下一次 `pages-deploy.yml` 部署（发布后自动触发或推送 main）即切换到 **online 构建 +
`/licenses/`**；`gh-pages` 每次部署 `force_orphan` 覆盖单提交历史，旧页面自动消失，**无需
手工删旧页面**。验证：

```bash
PAGES=https://bhxch.github.io/vviewer   # 按实际 Pages URL 调整
curl -fsS -o /dev/null -w '%{http_code}\n' "$PAGES/licenses/LICENSE"
curl -fsS "$PAGES/licenses/THIRD_PARTY_NOTICES.md" | head -5
```

- [ ] `/licenses/LICENSE`、`/licenses/THIRD_PARTY_NOTICES.md` 返回 200 且内容非空。
- [ ] 页面为 online 构建（无内置 grammar 资产，高亮走 CDN；PWA 旧 Service Worker 残留时按
      `docs/deploy.md` FAQ 硬刷新/清站点数据后复验）。
- [ ] 设置中心「关于」节许可链接指向本地 `/licenses/` 副本且可达。

## 5. 完成勾选表

| # | 项目 | 完成 |
| --- | --- | --- |
| 1 | §1 新 Release 23 个资产齐全、无旧 `grammar-wasm.tar.zst`、CI 体积/许可硬门通过 | [ ] |
| 2 | §1.2 web-dist / offline tar / vsix / GPL / rust-licenses 许可全文抽查通过（web/vsix/Pages 无 `rust/`；Rust 二进制分发面有 `licenses/rust`） | [ ] |
| 3 | §1.3 npm 新版本（core 全量 + p1..p6 + GPL grammar + GPL 渲染器）与 CDN URL 可达；source 包随附许可文本 | [ ] |
| 4 | §1.4 README/文档链接指向新版本（无旧 Release 链接） | [ ] |
| 5 | §2 旧 grammar 包（full + p1..p6）受影响版本逐版本 `npm deprecate` 完成并验证；未 unpublish；旧源码包未 deprecate | [ ] |
| 6 | §3 旧 Release（v0.1.0/v0.1.3/v0.1.4 + 被取代的 v0.1.5）删除完成；**未加 `--cleanup-tag`**；旧 tag 保留且 tree 页可访问 | [ ] |
| 7 | §4 Pages 已切 online + `/licenses/` 且可访问；旧 Pages 无需手工删除 | [ ] |
| 8 | 已知悉「已下载副本无法召回、旧副本许可义务不因删除消失」 | [ ] |
| 9 | §1.5 GPL 渲染器包首次发布前置（staged 占位 + Trusted Publisher 验证窗）、履约文件与 tag 重跑/内容漂移语义核对完成 | [ ] |

执行记录（手工填写）：

- 执行日期：`____-__-__`
- 新版本 / tag：`v____________`
- 操作人：`____________`
- npm deprecate 结果摘要：`________________________________________________`
- 旧 Release 删除结果摘要：`________________________________________________`
- 备注 / 异常：`________________________________________________`
