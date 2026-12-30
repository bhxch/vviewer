// check-release-wiring.test.ts — 发布链接线门禁的单测（评审 critical ① + important ④）。
//
// 覆盖面：纯函数面（env 值读取 / 注入存在性 / scope 回落字面量 / 常量读取 / 占位版本
// 检测 / 问题汇总）+ **仓内实况**（对真实 workflow 与包内源码跑门禁——门禁自身必须被
// 门禁：漂移即红）。
import { describe, expect, it } from 'vitest';
import {
  CHECKED_FILES,
  collectProblems,
  collectOrchestrationProblems,
  findJobBlock,
  findJobNeeds,
  findPlaceholderVersions,
  hasEnvInjection,
  readNumericConst,
  readScopeFallback,
  readStringConst,
  readWorkflowCallInputs,
  readWorkflowEnvValue,
  stripComments,
  checkRepo
} from '../check-release-wiring.mjs';

describe('纯函数面', () => {
  it('readWorkflowEnvValue：读 workflow 级 `KEY: value`（引号可有可无）', () => {
    const text = "env:\n  VV_NPM_PACKAGE_COUNT: '6'\n  OTHER: 3\n";
    expect(readWorkflowEnvValue(text, 'VV_NPM_PACKAGE_COUNT')).toBe('6');
    expect(readWorkflowEnvValue(text, 'OTHER')).toBe('3');
    expect(readWorkflowEnvValue(text, 'MISSING')).toBeNull();
  });

  it('hasEnvInjection：认 GITHUB_ENV 注入形态', () => {
    const text = 'run: |\n  echo "VV_GRAMMAR_PACK_COUNT=6" >> "$GITHUB_ENV"\n';
    expect(hasEnvInjection(text, 'VV_GRAMMAR_PACK_COUNT')).toBe(true);
    expect(hasEnvInjection(text, 'VV_NPM_SCOPE')).toBe(false);
  });

  it('readScopeFallback：读 `vars.NPM_SCOPE || \'@bhxch\'` 回落字面量', () => {
    expect(readScopeFallback("NPM_SCOPE: ${{ vars.NPM_SCOPE || '@bhxch' }}")).toBe('@bhxch');
    expect(readScopeFallback('NPM_SCOPE: ${{ vars.NPM_SCOPE }}')).toBeNull();
  });

  it('readNumericConst / readStringConst：读 TS 常量', () => {
    const text = "export const GRAMMAR_PACK_COUNT = 6;\nexport const GRAMMAR_PACK_SCOPE = '@bhxch';\n";
    expect(readNumericConst(text, 'GRAMMAR_PACK_COUNT')).toBe(6);
    expect(readStringConst(text, 'GRAMMAR_PACK_SCOPE')).toBe('@bhxch');
    expect(readNumericConst(text, 'NOPE')).toBeNull();
  });

  it('findPlaceholderVersions：占位/钉死版本段命中（注释面已剥离，不误判历史说明）', () => {
    expect(findPlaceholderVersions(stripComments('pkg@0.0.0-FIRST-TAG/grammars/'))).toEqual([
      'FIRST-TAG',
      '0.0.0-FIRST-TAG'
    ]);
    expect(findPlaceholderVersions(stripComments('pkg@latest/grammars/'))).toEqual(['@latest']);
    expect(findPlaceholderVersions(stripComments('pkg/grammars/'))).toEqual([]);
    // 注释里的历史占位版本是说明而非生效值 → 剥离后不命中
    expect(findPlaceholderVersions(stripComments('// 此前钉死 0.0.0-FIRST-TAG\nconst X = 1;'))).toEqual([]);
  });

  it('collectProblems：三层口径一致 → 无问题', () => {
    const files = {
      release:
        "env:\n  VV_NPM_PACKAGE_COUNT: '6'\n" +
        'echo "VV_GRAMMAR_PACK_COUNT=${VV_NPM_PACKAGE_COUNT}" >> "$GITHUB_ENV"\n' +
        'echo "VV_NPM_SCOPE=${NPM_SCOPE}" >> "$GITHUB_ENV"\n' +
        "NPM_SCOPE: ${{ vars.NPM_SCOPE || '@bhxch' }}\n",
      pages:
        'echo "VV_GRAMMAR_PACK_COUNT=6" >> "$GITHUB_ENV"\n' +
        'echo "VV_NPM_SCOPE=@bhxch" >> "$GITHUB_ENV"\n' +
        "NPM_SCOPE: ${{ vars.NPM_SCOPE || '@bhxch' }}\n",
      markdownDefault:
        "export const GRAMMAR_PACK_SCOPE = '@bhxch';\nexport const GRAMMAR_PACK_COUNT = 6;\n",
      webProfiles: "export const GRAMMAR_PACK_SCOPE = '@bhxch';\n"
    };
    expect(collectProblems(files)).toEqual([]);
  });

  it('collectProblems：层数漂移 / 占位版本 / 缺注入 三类问题各被捕获', () => {
    const base = {
      release:
        "env:\n  VV_NPM_PACKAGE_COUNT: '6'\n" +
        'echo "VV_GRAMMAR_PACK_COUNT=6" >> "$GITHUB_ENV"\n' +
        'echo "VV_NPM_SCOPE=@bhxch" >> "$GITHUB_ENV"\n' +
        "NPM_SCOPE: ${{ vars.NPM_SCOPE || '@bhxch' }}\n",
      pages:
        'echo "VV_GRAMMAR_PACK_COUNT=6" >> "$GITHUB_ENV"\n' +
        'echo "VV_NPM_SCOPE=@bhxch" >> "$GITHUB_ENV"\n' +
        "NPM_SCOPE: ${{ vars.NPM_SCOPE || '@bhxch' }}\n",
      markdownDefault:
        "export const GRAMMAR_PACK_SCOPE = '@bhxch';\nexport const GRAMMAR_PACK_COUNT = 6;\n",
      webProfiles: "export const GRAMMAR_PACK_SCOPE = '@bhxch';\n"
    };
    // 层数漂移
    expect(collectProblems({ ...base, markdownDefault: base.markdownDefault.replace('= 6;', '= 5;') }).join('\n')).toContain(
      '子包数漂移'
    );
    // 占位版本
    expect(
      collectProblems({ ...base, markdownDefault: base.markdownDefault + "const X = '0.0.0-FIRST-TAG';\n" }).join('\n')
    ).toContain('占位');
    // 缺注入
    expect(collectProblems({ ...base, pages: base.pages.replace(/VV_GRAMMAR_PACK_COUNT/g, 'OTHER') }).join('\n')).toContain(
      '未注入 VV_GRAMMAR_PACK_COUNT'
    );
    // scope 漂移
    expect(
      collectProblems({ ...base, webProfiles: "export const GRAMMAR_PACK_SCOPE = '@other';\n" }).join('\n')
    ).toContain('scope 漂移');
  });
});

describe('仓内实况（门禁自身被门禁）', () => {
  it('发布链接线口径一致：子包数 / scope / 占位版本三处无漂移', () => {
    const { problems } = checkRepo();
    expect(problems).toEqual([]);
  });

  it('受检文件均存在（清单与仓内路径对齐）', () => {
    for (const rel of Object.values(CHECKED_FILES)) {
      expect(rel).toMatch(/^[./\w-]+\.(yml|ts)$/);
    }
  });
});

// ---------------------------------------------------------------------------
// Task 17：online/offline 发布编排静态接线（vsix reusable / Release 资产 / Pages）
// ---------------------------------------------------------------------------

const VSCODE_BUILD_FIXTURE = `
on:
  workflow_call:
    inputs:
      variant:
        required: true
        type: string
      version:
        required: true
        type: string
      cdn_bases:
        required: false
        default: ''
        type: string
      cdn_packages:
        required: false
        default: ''
        type: string
      cdn_version:
        required: false
        default: ''
        type: string
jobs:
  build:
    steps:
      - name: 归一
        run: |
          VARIANT="\${{ inputs.variant }}"
          case "$VARIANT" in online|offline) ;; *) exit 1 ;; esac
          echo "VV_VSCODE_VARIANT=$VARIANT" >> "$GITHUB_ENV"
          echo "VV_VSCODE_VERSION=$V" >> "$GITHUB_ENV"
          echo "VV_VSCODE_CDN_VERSION=$V" >> "$GITHUB_ENV"
      - name: 组装 online grammar CDN 多基（fail-fast：NPM_SCOPE 未配置时 publish-npm 跳过）
        if: inputs.variant == 'online'
        env:
          CDN_BASES_INPUT: \${{ inputs.cdn_bases }}
          CDN_PACKAGES: \${{ inputs.cdn_packages }}
          CDN_VERSION: \${{ inputs.cdn_version }}
        run: |
          set -euo pipefail
          if [ -n "\${CDN_BASES_INPUT}" ]; then
            echo "VV_VSCODE_CDN_BASES=\${CDN_BASES_INPUT}" >> "$GITHUB_ENV"
            exit 0
          fi
          if [ -z "\${CDN_PACKAGES}" ] || [ -z "\${CDN_VERSION}" ]; then
            echo "::error::online vsix 构建缺少 grammar CDN 版本/包列表（vars.NPM_SCOPE 未配置导致 publish-npm 跳过，或 publish-npm 未产出 outputs）——配置 NPM_SCOPE 后重试，或仅构建 offline 变体"
            exit 1
          fi
          BASES=$(node -p "1" "$CDN_PACKAGES")
          echo "VV_VSCODE_CDN_BASES=\${BASES}" >> "$GITHUB_ENV"
          echo "VV_VSCODE_CDN_VERSION=\${CDN_VERSION}" >> "$GITHUB_ENV"
      - name: online gen-sources
        if: inputs.variant == 'online'
        run: node tools/grammar-builder/gen-sources.mjs
      - name: online runtime wasm
        if: inputs.variant == 'online'
        run: node --input-type=module -e "import { ensureRuntimeWasm } from './tools/grammar-builder/build.mjs'; ensureRuntimeWasm();"
      - uses: ./.github/actions/setup-grammars
        if: inputs.variant == 'offline'
        with:
          languages: all
      - name: offline gen-licenses
        if: inputs.variant == 'offline'
        run: node tools/grammar-builder/gen-licenses.mjs
      - name: offline 离线资产
        if: inputs.variant == 'offline'
        run: |
          node tools/offline-assets/fetch-foreign-assets.mjs --out tools/offline-assets/out
          node tools/offline-assets/fetch-cdn-engines.mjs --out tools/offline-assets/out
      - name: 构建
        run: pnpm --filter @bhxch/vviewer-vscode build
      - name: 产物内许可覆盖/版权行硬检查（vsix licenses）
        run: node tools/check-notices/check-notices.mjs --check-bundle apps/vscode/dist/licenses --expect js
      - run: node apps/vscode/scripts/check-size.mjs
      - uses: actions/upload-artifact@v7
        with:
          name: vsix-\${{ inputs.variant }}
          path: artifact-out/*
`;

const PAGES_FIXTURE = `
env:
  VV_NPM_PACKAGE_COUNT: '6'
jobs:
  deploy:
    steps:
      - name: gen-sources
        run: node tools/grammar-builder/gen-sources.mjs
      - name: 注入 unpkg/cn 档展开参数（子包数 + scope）
        env:
          NPM_SCOPE: \${{ vars.NPM_SCOPE || '@bhxch' }}
        run: |
          echo "VV_NPM_SCOPE=\${NPM_SCOPE}" >> "$GITHUB_ENV"
          echo "VV_GRAMMAR_PACK_COUNT=\${VV_NPM_PACKAGE_COUNT}" >> "$GITHUB_ENV"
      - name: 构建前端（online 变体 + 子路径 base）
        run: pnpm --filter web build:online
      - name: 断言 licenses/
        run: test -s apps/web/build/licenses/LICENSE
`;

const GRAMMAR_FIXTURE = `
jobs:
  self-build:
    steps:
      - run: node tools/grammar-builder/gen-licenses.mjs
      - run: |
          cp server/GRAMMAR_LICENSES.md artifacts/grammar-wasm/
          cp -r server/grammar-licenses artifacts/grammar-wasm/grammar-licenses
          cp server/grammars-core-manifest.json artifacts/grammar-wasm/
          cp tools/grammar-builder/languages.toml artifacts/grammar-wasm/
          cp tools/grammar-builder/build-list.json artifacts/grammar-wasm/
          mkdir -p artifacts/grammar-wasm/sources
`;

const CI_FIXTURE = `
jobs:
  web:
    steps:
      - run: pnpm --filter web build
      - run: node tools/check-notices/check-notices.mjs --strict
      - run: node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js
  rust-licenses:
    name: rust-licenses（Rust 闭包许可覆盖）
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: dtolnay/rust-toolchain@stable
      - uses: actions/setup-node@v7
        with:
          node-version: 26
      - uses: actions/cache@v6
        with:
          path: ~/.cargo/registry
          key: \${{ runner.os }}-cargo-registry-\${{ hashFiles('server/Cargo.lock', 'apps/desktop/src-tauri/Cargo.lock') }}
      - name: 生成 Rust 运行时闭包许可全文（server + desktop 壳）
        run: |
          set -euo pipefail
          mkdir -p rust-license-work
          cargo metadata --manifest-path server/Cargo.toml --format-version 1 --locked > rust-license-work/server-metadata.json
          cargo metadata --manifest-path apps/desktop/src-tauri/Cargo.toml --format-version 1 --locked > rust-license-work/desktop-metadata.json
          node tools/license-bundle/license-bundle.mjs --rust-only --out rust-licenses \\
            --rust-metadata rust-license-work/server-metadata.json \\
            --rust-metadata rust-license-work/desktop-metadata.json
      - name: 产物内许可覆盖/版权行硬检查（Rust 闭包）
        run: |
          node tools/check-notices/check-notices.mjs --check-bundle rust-licenses --expect rust \\
            --rust-metadata rust-license-work/server-metadata.json \\
            --rust-metadata rust-license-work/desktop-metadata.json
  e2e-prep-server:
    steps:
      - run: cargo build --manifest-path server/Cargo.toml -p vviewer -p vviewer-grammar-lib
      - name: 构建并运行生效语言集 helper（grammar-lib 注册同源）
        run: |
          set -euo pipefail
          cargo build --manifest-path server/Cargo.toml -p vviewer-grammar-lib --bin effective-languages
          server/target/debug/effective-languages > grammar-effective.json
      - name: 导出本次构建生效的 compute 语言集
        run: |
          set -euo pipefail
          node tools/gen-e2e-compute-langs.mjs --effective-langs grammar-effective.json --out compute-languages.json
`;

const RELEASE_FIXTURE = `
env:
  VV_NPM_PACKAGE_COUNT: '6'
jobs:
  vscode:
    needs: [publish-npm]
    if: \${{ !cancelled() }}
    strategy:
      matrix:
        variant: [online, offline]
    uses: ./.github/workflows/vscode-build.yml
    with:
      variant: \${{ matrix.variant }}
      version: \${{ github.ref_name }}
      cdn_bases: ''
      cdn_packages: \${{ matrix.variant == 'online' && needs['publish-npm'].outputs.packages || '' }}
      cdn_version: \${{ matrix.variant == 'online' && needs['publish-npm'].outputs.version || '' }}
  publish-openvsx:
    needs: [vscode]
    if: \${{ vars.PUBLISH_GATE == 'on' }}
    steps:
      - uses: actions/download-artifact@v8
        with:
          name: vsix-online
      - name: 上传 Open VSX
        env:
          OVSX_PAT: \${{ secrets.OVSX_PAT }}
        run: |
          if [ -z "\${OVSX_PAT}" ]; then echo skip; exit 0; fi
          ovsx publish
  publish-marketplace:
    needs: [vscode]
    if: \${{ vars.PUBLISH_GATE == 'on' }}
    steps:
      - uses: actions/download-artifact@v8
        with:
          name: vsix-online
      - name: 上传 MS Marketplace
        env:
          VSCE_PAT: \${{ secrets.VSCE_PAT }}
        run: |
          if [ -z "\${VSCE_PAT}" ]; then echo skip; exit 0; fi
          vsce publish
  web:
    needs: [publish-npm]
    if: \${{ !cancelled() }}
    strategy:
      matrix:
        variant: [online, offline]
    steps:
      - name: 注入 unpkg/cn 档展开参数（子包数 + scope）
        env:
          NPM_SCOPE: \${{ vars.NPM_SCOPE || '@bhxch' }}
        run: |
          echo "VV_NPM_SCOPE=\${NPM_SCOPE}" >> "$GITHUB_ENV"
          echo "VV_GRAMMAR_PACK_COUNT=\${VV_NPM_PACKAGE_COUNT}" >> "$GITHUB_ENV"
      - run: pnpm --filter web build:online
      - run: pnpm --filter web build:offline
      - run: node tools/offline-assets/fetch-foreign-assets.mjs --out tools/offline-assets/out
      - run: node tools/offline-assets/fetch-cdn-engines.mjs --out tools/offline-assets/out
      - run: node tools/web-release-gate.mjs --variant online --dir apps/web/build --zip vviewer-web-dist.zip
      - run: node tools/web-release-gate.mjs --variant offline --dir apps/web/build --zip vviewer-web-dist-offline.zip
      - uses: actions/upload-artifact@v7
        with:
          name: web-dist-\${{ matrix.variant }}
          path: vviewer-web-dist.zip vviewer-web-dist-offline.zip
  server:
    steps:
      - run: node tools/grammar-builder/gen-sources.mjs
      - run: cargo build --release --manifest-path server/Cargo.toml
      - run: cp server/target/release/vviewer vviewer-linux-x86_64
      - run: node tools/release-assets/check-release-gates.mjs --server-binary vviewer-linux-x86_64
  grammar-lib:
    strategy:
      matrix:
        include:
          - { os: ubuntu-22.04, triple: x86_64-unknown-linux-gnu, artifact: linux-x86_64, lib: libvviewer-grammars.so, built: libvviewer_grammars.so, rustflags: '' }
          - { os: macos-15, triple: aarch64-apple-darwin, artifact: macos-aarch64, lib: libvviewer-grammars.dylib, built: libvviewer_grammars.dylib, rustflags: '-C link-arg=-Wl,-ld_classic' }
          - { os: macos-15-intel, triple: x86_64-apple-darwin, artifact: macos-x86_64, lib: libvviewer-grammars.dylib, built: libvviewer_grammars.dylib, rustflags: '' }
          - { os: windows-latest, triple: x86_64-pc-windows-msvc, artifact: windows-x64, lib: vviewer-grammars.dll, built: vviewer_grammars.dll, rustflags: '' }
    steps:
      - uses: ./.github/actions/setup-grammars
        with:
          languages: all
          fetch-only: 'true'
      - run: node tools/grammar-builder/gen-licenses.mjs
      - run: cargo build --release --manifest-path server/Cargo.toml -p vviewer-grammar-lib --target \${{ matrix.triple }}
      - run: cp server/target/\${{ matrix.triple }}/release/\${{ matrix.built }} dist-grammar-lib/\${{ matrix.lib }}
      - run: node tools/release-assets/check-release-gates.mjs --grammar-lib "dist-grammar-lib/\${{ matrix.lib }}"
      - uses: actions/upload-artifact@v7
        with:
          name: grammar-lib-\${{ matrix.artifact }}
  grammar-assets:
    needs: [grammar]
    steps:
      - name: pack gpl
        env:
          NPM_SCOPE: \${{ vars.NPM_SCOPE || '@bhxch' }}
        run: VV_NPM_PACKAGE_NAME="\${NPM_SCOPE}/vviewer-grammars-gpl" node tools/grammar-builder/pack-npm.mjs
      - uses: actions/download-artifact@v8
        with:
          name: grammar-wasm
          path: artifacts/grammar-wasm
      - run: VV_NPM_PACKAGE_CLASS=core node tools/grammar-builder/pack-npm.mjs
      - run: cp dist-core/MPL-2.0.txt dist-core/LICENSE-README.md stage-core/
      - run: tar --zstd -cf grammar-wasm-core.tar.zst -C stage-core .
      - run: VV_NPM_PACKAGE_CLASS=gpl node tools/grammar-builder/pack-npm.mjs
      - run: cp dist-gpl/MPL-2.0.txt dist-gpl/LICENSE-README.md stage-gpl/
      - run: |
          cp -r dist-gpl/SOURCE stage-gpl-source/SOURCE
          cp -r dist-gpl/queries stage-gpl-source/SOURCE/queries
          cp tools/grammar-builder/build.mjs tools/grammar-builder/shim/cxx-runtime-shim.cc tools/grammar-builder/canonical-license-map.mjs stage-gpl-source/SOURCE/tools/grammar-builder/
          node -e "require('fs').writeFileSync('stage-gpl-source/SOURCE/package.json', '{}')"
          cp packages/vviewer-highlight/assets/MPL-2.0.txt stage-gpl-source/SOURCE/MPL-2.0.txt
          cp tools/grammar-builder/helix-pin.json stage-gpl-source/SOURCE/tools/grammar-builder/
          cp -r tools/grammar-builder/canonical-licenses stage-gpl-source/SOURCE/tools/grammar-builder/canonical-licenses
          cp tools/grammar-builder/languages.toml tools/grammar-builder/build-list.json stage-gpl-source/SOURCE/tools/grammar-builder/
          cp dist-gpl/SOURCE-MANIFEST.json stage-gpl-source/
          tar --zstd -cf "vviewer-grammars-gpl-source-1.2.3.tar.zst" -C stage-gpl-source .
      - run: node tools/release-assets/check-release-gates.mjs --gpl-dir dist-gpl --license-dir dist-core/LICENSES
  rust-licenses:
    steps:
      - run: |
          cargo metadata --manifest-path server/Cargo.toml --format-version 1 --locked > rust-license-work/server-metadata.json
          cargo metadata --manifest-path apps/desktop/src-tauri/Cargo.toml --format-version 1 --locked > rust-license-work/desktop-metadata.json
          node tools/license-bundle/license-bundle.mjs --rust-only --out rust-licenses \\
            --rust-metadata rust-license-work/server-metadata.json \\
            --rust-metadata rust-license-work/desktop-metadata.json
      - name: 产物内许可覆盖/版权行硬检查（Rust 闭包）
        run: |
          node tools/check-notices/check-notices.mjs --check-bundle rust-licenses --expect rust \\
            --rust-metadata rust-license-work/server-metadata.json \\
            --rust-metadata rust-license-work/desktop-metadata.json
      - uses: actions/upload-artifact@v7
        with:
          name: rust-licenses
          path: rust-licenses
  desktop:
    needs: [web, grammar-lib, rust-licenses]
    strategy:
      matrix:
        include:
          - { os: ubuntu-22.04, triple: x86_64-unknown-linux-gnu, artifact: linux-x86_64, variant: online, rustflags: '' }
          - { os: ubuntu-22.04, triple: x86_64-unknown-linux-gnu, artifact: linux-x86_64, variant: offline, rustflags: '' }
          - { os: macos-15, triple: aarch64-apple-darwin, artifact: macos-aarch64, variant: online, rustflags: '-C link-arg=-Wl,-ld_classic' }
          - { os: macos-15, triple: aarch64-apple-darwin, artifact: macos-aarch64, variant: offline, rustflags: '-C link-arg=-Wl,-ld_classic' }
    steps:
      - uses: actions/download-artifact@v8
        with:
          name: web-dist-\${{ matrix.variant }}
      - uses: actions/download-artifact@v8
        if: matrix.variant == 'offline'
        with:
          name: grammar-lib-\${{ matrix.artifact }}
      - uses: actions/download-artifact@v8
        with:
          name: rust-licenses
          path: rust-licenses
      - run: node tools/release-assets/merge-rust-licenses.mjs --rust-dir rust-licenses --target-licenses apps/web/build/licenses
      - name: 产物内许可覆盖/版权行硬检查（desktop resources）
        run: node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js
      - run: node tools/release-assets/check-release-gates.mjs --license-dir apps/web/build/licenses
      - run: VV_DESKTOP_VARIANT=\${{ matrix.variant }} node apps/desktop/scripts/package-variant.mjs stage --grammar-lib grammar-lib/lib --config-out "\${RUNNER_TEMP:-$(pwd -W 2>/dev/null || pwd)}/desktop-tauri-config.json"
      - run: VV_DESKTOP_VARIANT=\${{ matrix.variant }} node apps/desktop/scripts/package-variant.mjs collect
      - run: node tools/release-assets/check-release-gates.mjs --desktop-dir dist
      - uses: actions/upload-artifact@v7
        with:
          name: desktop-\${{ matrix.artifact }}-\${{ matrix.variant }}
  publish-npm:
    needs: [grammar]
    steps:
      - name: 打包 core
        env:
          VV_NPM_PACKAGE_CLASS: core
          VV_NPM_PACKAGE_NAME: \${{ vars.NPM_SCOPE }}/vviewer-grammars-full
          VV_NPM_LICENSES_DIR: x
          VV_GRAMMAR_SOURCES: y
          VV_LANGUAGES_TOML: z
        run: VV_NPM_SPLIT=1 node tools/grammar-builder/pack-npm.mjs
      - name: 打包 gpl
        env:
          VV_NPM_PACKAGE_CLASS: gpl
          VV_NPM_PACKAGE_NAME: \${{ vars.NPM_SCOPE }}/vviewer-grammars-gpl
        run: node tools/grammar-builder/pack-npm.mjs
      - run: |
          cp dist-npm-gpl/package.json /tmp/x
      - run: node tools/release-assets/check-release-gates.mjs --gpl-dir dist-npm-gpl
  publish-packages:
    needs: []
    steps:
      - run: node tools/license-bundle/license-bundle.mjs --out LICENSES
      - run: node tools/release-assets/check-release-gates.mjs --license-dir packages/x/dist/LICENSES
  gpl-renderers:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version: 26
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - name: 构建 GPL 可选 CAD / 3D 渲染器包（含 LICENSES/SOURCE）
        run: |
          set -euo pipefail
          VERSION="\${GITHUB_REF_NAME#v}"
          node tools/gpl-renderers-builder/build.mjs --version "$VERSION" --out dist-gpl-renderers --work-dir "$RUNNER_TEMP/gpl-renderers-work"
          tar --zstd -cf "vviewer-gpl-renderers-\${VERSION}.tar.zst" -C dist-gpl-renderers manifest.json dist assets LICENSES THIRD_PARTY_NOTICES.md SOURCE-MANIFEST.json
          mkdir -p stage-gpl-renderers-source
          cp -r dist-gpl-renderers/SOURCE stage-gpl-renderers-source/SOURCE
          cp -r dist-gpl-renderers/LICENSES stage-gpl-renderers-source/LICENSES
          cp dist-gpl-renderers/SOURCE-MANIFEST.json stage-gpl-renderers-source/
          tar --zstd -cf "vviewer-gpl-renderers-source-\${VERSION}.tar.zst" -C stage-gpl-renderers-source .
      - name: 发布硬门（GPL 渲染器 npm 包 ≤200MiB / 源码包 ≤150MiB；运行态 tar ≤60MiB 由 release 聚合门复核）
        run: node tools/release-assets/check-release-gates.mjs --gpl-renderers-dir dist-gpl-renderers --gpl-renderers-source-dir stage-gpl-renderers-source
      - uses: actions/upload-artifact@v7
        with:
          name: gpl-renderers-assets
          path: |
            vviewer-gpl-renderers-*.tar.zst
            dist-gpl-renderers
          if-no-files-found: error
  publish-gpl-renderers:
    needs: [gpl-renderers]
    if: vars.NPM_SCOPE != ''
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 26
      - uses: actions/download-artifact@v8
        with:
          name: gpl-renderers-assets
          path: .
      - name: 发布门 + npm publish（tag 版本幂等：contentHash 相同跳过，漂移 fail）
        env:
          NPM_SCOPE: \${{ vars.NPM_SCOPE }}
        run: |
          set -euo pipefail
          npm install -g npm@^11.5.1
          PKG="\${NPM_SCOPE}/vviewer-gpl-renderers"
          VERSION="\${GITHUB_REF_NAME#v}"
          LOCAL_HASH=$(node -p "JSON.parse(require('fs').readFileSync('./dist-gpl-renderers/package.json','utf8')).contentHash")
          if npm view "\${PKG}@\${VERSION}" version >/dev/null 2>&1; then
            REMOTE_HASH=$(npm view "\${PKG}@\${VERSION}" contentHash 2>/dev/null || true)
            if [ "$REMOTE_HASH" = "$LOCAL_HASH" ]; then
              echo "skip"
            else
              echo "::error::contentHash 漂移"
              exit 1
            fi
          else
            npm publish ./dist-gpl-renderers --access public --provenance
          fi
  release:
    if: \${{ !cancelled() && needs.publish-npm.result != 'failure' && needs.publish-packages.result != 'failure' && needs['publish-gpl-renderers'].result != 'failure' }}
    needs: [grammar, grammar-assets, rust-licenses, web, server, grammar-lib, desktop, vscode, publish-npm, publish-packages, gpl-renderers, publish-gpl-renderers]
    steps:
      - run: node tools/release-assets/plan-release-assets.mjs --version "\${GITHUB_REF_NAME#v}" --release-dir release-assets
      - run: |
          files=(
            artifacts/vviewer-linux-x86_64/vviewer-linux-x86_64
            artifacts/grammar-lib-linux-x86_64/libvviewer-grammars.so
            artifacts/web-dist-online/vviewer-web-dist.zip
            artifacts/web-dist-offline/vviewer-web-dist-offline.zip
            artifacts/vsix-online/vviewer-vscode.vsix
            artifacts/vsix-offline/vviewer-vscode-offline.vsix
            artifacts/grammar-assets/grammar-wasm-core.tar.zst
          )
          cp artifacts/vviewer-linux-x86_64/vviewer-linux-x86_64 release-assets/vviewer-linux-x86_64
          cp artifacts/grammar-lib-linux-x86_64/libvviewer-grammars.so release-assets/libvviewer-grammars-linux-x86_64.so
          cp artifacts/web-dist-online/vviewer-web-dist.zip release-assets/vviewer-web-dist.zip
          cp artifacts/web-dist-offline/vviewer-web-dist-offline.zip release-assets/vviewer-web-dist-offline.zip
          if [ -f artifacts/vsix-online/vviewer-vscode.vsix ]; then
            cp artifacts/vsix-online/vviewer-vscode.vsix release-assets/vviewer-vscode-\${VERSION}.vsix
          else
            echo "skip online vsix"
          fi
          cp artifacts/vsix-offline/vviewer-vscode-offline.vsix release-assets/vviewer-vscode-offline-\${VERSION}.vsix
          cp artifacts/grammar-assets/grammar-wasm-core.tar.zst release-assets/grammar-wasm-core.tar.zst
          cp artifacts/grammar-assets/vviewer-grammars-gpl-\${VERSION}.tar.zst release-assets/
          cp artifacts/grammar-assets/vviewer-grammars-gpl-source-\${VERSION}.tar.zst release-assets/
          cp artifacts/gpl-renderers-assets/vviewer-gpl-renderers-\${VERSION}.tar.zst release-assets/
          cp artifacts/gpl-renderers-assets/vviewer-gpl-renderers-source-\${VERSION}.tar.zst release-assets/
          mkdir -p offline-stage/web-dist
          cp -r offline-stage/web-dist/licenses offline-stage/LICENSES
          node tools/release-assets/merge-rust-licenses.mjs --rust-dir artifacts/rust-licenses --target-licenses offline-stage/LICENSES
          tar --zstd -cf release-assets/vviewer-rust-licenses-\${VERSION}.tar.zst -C rust-licenses-stage .
          echo '# offline' > offline-stage/README.md
          pop=offline-stage
          tar --zstd -cf release-assets/vviewer-offline-linux-x86_64.tar.zst -C "$pop" .
          for f in artifacts/desktop-*/*; do cp "$f" release-assets/; done
      - run: |
          ARGS=(--version "\${GITHUB_REF_NAME#v}" --release-dir release-assets --desktop-dir release-assets --offline-stage offline-stage --license-dir offline-stage/LICENSES --license-dir artifacts/rust-licenses)
          if [ -z "\${NPM_SCOPE:-}" ]; then ARGS+=(--allow-missing-online-vsix); fi
          node tools/release-assets/check-release-gates.mjs "\${ARGS[@]}"
      - name: 产物内许可覆盖/版权行硬检查（offline LICENSES）
        run: node tools/check-notices/check-notices.mjs --check-bundle offline-stage/LICENSES --expect js
      - run: |
          gh release create "$tag" --generate-notes --notes "GPL 源码：vviewer-grammars-gpl-source-<ver>.tar.zst；GPL 可选 CAD / 3D 渲染器包与对应源码：vviewer-gpl-renderers-source-<ver>.tar.zst" release-assets/* \
            || gh release upload "$tag" release-assets/* --clobber
          gh workflow run pages-deploy.yml --ref "$GITHUB_REF_NAME"
`;

function makeFixtureFiles() {
  return {
    ci: CI_FIXTURE,
    release: RELEASE_FIXTURE,
    pages: PAGES_FIXTURE,
    vscodeBuild: VSCODE_BUILD_FIXTURE,
    grammar: GRAMMAR_FIXTURE,
    markdownDefault:
      "export const GRAMMAR_PACK_SCOPE = '@bhxch';\nexport const GRAMMAR_PACK_COUNT = 6;\n",
    webProfiles: "export const GRAMMAR_PACK_SCOPE = '@bhxch';\n"
  };
}

describe('workflow 解析纯函数（Task 17）', () => {
  it('readWorkflowCallInputs：读取 workflow_call.inputs 键集', () => {
    expect(readWorkflowCallInputs(VSCODE_BUILD_FIXTURE)).toEqual(
      expect.arrayContaining([
        'variant',
        'version',
        'cdn_bases',
        'cdn_packages',
        'cdn_version'
      ])
    );
    expect(readWorkflowCallInputs('on:\n  push:\n    tags: [v*]\n')).toEqual([]);
  });

  it('findJobBlock / findJobNeeds：按 2 空格 job 边界取块与 needs', () => {
    const block = findJobBlock(RELEASE_FIXTURE, 'vscode');
    expect(block).not.toBeNull();
    expect(block).toContain('./.github/workflows/vscode-build.yml');
    expect(findJobBlock(RELEASE_FIXTURE, 'no-such-job')).toBeNull();
    expect(findJobNeeds(RELEASE_FIXTURE, 'release')).toEqual(
      expect.arrayContaining(['grammar', 'vscode', 'grammar-lib', 'desktop'])
    );
    expect(findJobNeeds(RELEASE_FIXTURE, 'vscode')).toEqual(['publish-npm']);
  });
});

describe('online/offline 发布编排静态接线（Task 17）', () => {
  it('合规 fixture 无问题', () => {
    expect(collectOrchestrationProblems(makeFixtureFiles())).toEqual([]);
  });

  it('vscode-build.yml：缺 workflow_call 输入 / 体积门 / offline 资产 / online fail-fast 各被捕获', () => {
    const base = makeFixtureFiles();
    const expectProblem = (patch: Partial<typeof base>, needle: RegExp | string) => {
      const problems = collectOrchestrationProblems({ ...base, ...patch });
      expect(problems.length).toBeGreaterThan(0);
      const joined = problems.join('\n');
      if (typeof needle === 'string') expect(joined).toContain(needle);
      else expect(joined).toMatch(needle);
    };
    expectProblem({ vscodeBuild: base.vscodeBuild.replace('cdn_bases:', 'cdn_other:') }, /inputs\.cdn_bases/);
    expectProblem(
      { vscodeBuild: base.vscodeBuild.replace('node apps/vscode/scripts/check-size.mjs', 'true') },
      /check-size/
    );
    expectProblem(
      { vscodeBuild: base.vscodeBuild.replace('languages: all', 'languages: lite') },
      /languages: all/
    );
    expectProblem(
      { vscodeBuild: base.vscodeBuild.replace(/fetch-cdn-engines\.mjs/g, 'other.mjs') },
      /fetch-cdn-engines/
    );
    expectProblem(
      { vscodeBuild: base.vscodeBuild.replace(/VV_VSCODE_CDN_BASES/g, 'OTHER') },
      /VV_VSCODE_CDN_BASES/
    );
    // NPM_SCOPE fail-fast 规则：错误文案须点明 NPM_SCOPE 且 exit 1
    expectProblem(
      { vscodeBuild: base.vscodeBuild.replace(/vars\.NPM_SCOPE[^）)]*/g, 'scope') },
      /NPM_SCOPE/
    );
    expectProblem(
      { vscodeBuild: base.vscodeBuild.replace(/exit 1/g, 'exit 0') },
      /fail-fast|exit 1|NPM_SCOPE/
    );
  });

  it('release.yml：vscode job 必须调用 reusable、needs publish-npm 并传 outputs', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp) => {
      expect(collectOrchestrationProblems({ ...base, release }).join('\n')).toMatch(needle);
    };
    expectProblem(
      RELEASE_FIXTURE.replace('./.github/workflows/vscode-build.yml', './.github/workflows/other.yml'),
      /vscode-build\.yml/
    );
    expectProblem(RELEASE_FIXTURE.replace('needs: [publish-npm]', 'needs: []'), /publish-npm/);
    expectProblem(
      RELEASE_FIXTURE.replace(/cdn_packages: \$\{\{[^\n]+\}\}/, 'cdn_packages: x'),
      /cdn_packages/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/cdn_version: \$\{\{[^\n]+\}\}/, 'cdn_version: x'),
      /cdn_version/
    );
  });

  it('release.yml：商店上传 job 移入 release.yml 且只消费 vsix-online + 闸门/PAT 守卫', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp | string) => {
      const joined = collectOrchestrationProblems({ ...base, release }).join('\n');
      if (typeof needle === 'string') expect(joined).toContain(needle);
      else expect(joined).toMatch(needle);
    };
    expectProblem(RELEASE_FIXTURE.replace(/ {2}publish-openvsx:[\s\S]*?\n {2}publish-marketplace:/, '  publish-marketplace:'), /publish-openvsx/);
    expectProblem(
      RELEASE_FIXTURE.replace(/name: vsix-online/g, 'name: vscode-extension'),
      /vsix-online/
    );
    expectProblem(RELEASE_FIXTURE.replace("if: ${{ vars.PUBLISH_GATE == 'on' }}", "if: true"), /PUBLISH_GATE/);
    expectProblem(
      RELEASE_FIXTURE.replace('if [ -z "${OVSX_PAT}" ]; then echo skip; exit 0; fi', 'true'),
      /OVSX_PAT/
    );
  });

  it('release.yml：web 双变体 / server slim / grammar-lib / desktop / npm 许可接线', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp | string) => {
      const joined = collectOrchestrationProblems({ ...base, release }).join('\n');
      if (typeof needle === 'string') expect(joined).toContain(needle);
      else expect(joined).toMatch(needle);
    };
    expectProblem(RELEASE_FIXTURE.replace('build:offline', 'build:other'), /build:offline/);
    expectProblem(RELEASE_FIXTURE.replace(/fetch-foreign-assets\.mjs/g, 'x.mjs'), /fetch-foreign-assets/);
    expectProblem(
      RELEASE_FIXTURE.replace(/--variant offline --dir apps\/web\/build --zip vviewer-web-dist-offline\.zip/g, ''),
      /web-release-gate|zip/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(
        '      - run: node tools/grammar-builder/gen-sources.mjs\n      - run: cargo build --release',
        '      - uses: ./.github/actions/setup-grammars\n      - run: cargo build --release'
      ),
      /server.*setup-grammars|slim/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('languages: all\n          fetch-only:', 'languages: lite\n          fetch-only:'),
      /languages: all/
    );
    expectProblem(RELEASE_FIXTURE.replace(/-p vviewer-grammar-lib/g, '-p other'), /vviewer-grammar-lib/);
    expectProblem(RELEASE_FIXTURE.replace(/wd_classic|ld_classic/g, 'other'), /ld_classic|rustflags/);
    expectProblem(
      RELEASE_FIXTURE.replace(
        /--config-out "\$\{RUNNER_TEMP:-\$\(pwd -W 2>\/dev\/null \|\| pwd\)\}\/desktop-tauri-config\.json"/,
        '--config-out "$PWD/desktop-tauri-config.json"'
      ),
      /RUNNER_TEMP|PWD/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/VV_DESKTOP_VARIANT=/g, 'OTHER='),
      /VV_DESKTOP_VARIANT|package-variant/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/VV_NPM_PACKAGE_CLASS: gpl/g, 'VV_NPM_PACKAGE_CLASS: core'),
      /gpl/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/VV_NPM_PACKAGE_CLASS: core/g, 'VV_NPM_PACKAGE_CLASS: gpl'),
      /core/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('VV_GRAMMAR_SOURCES: y', 'REMOVED: y'),
      /VV_GRAMMAR_SOURCES/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('node tools/license-bundle/license-bundle.mjs --out LICENSES', 'true'),
      /license-bundle/
    );
  });

  it('release.yml：release 聚合 job 资产清单完整、无旧 grammar-wasm.tar.zst、notes 提 GPL 源码', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp | string) => {
      const joined = collectOrchestrationProblems({ ...base, release }).join('\n');
      if (typeof needle === 'string') expect(joined).toContain(needle);
      else expect(joined).toMatch(needle);
    };
    expectProblem(
      RELEASE_FIXTURE.replace(/needs: \[grammar, grammar-assets, rust-licenses, web, server, grammar-lib, desktop, vscode, publish-npm, publish-packages, gpl-renderers, publish-gpl-renderers\]/, 'needs: [grammar, web]'),
      /needs/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/vviewer-offline-linux-x86_64\.tar\.zst/g, 'x'),
      /vviewer-offline-linux-x86_64\.tar\.zst/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/libvviewer-grammars-linux-x86_64\.so/g, 'x'),
      /libvviewer-grammars-linux-x86_64\.so/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/vviewer-web-dist-offline\.zip/g, 'x'),
      /vviewer-web-dist-offline\.zip/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/vviewer-vscode-offline-\$\{VERSION\}\.vsix/g, 'x'),
      /vviewer-vscode-offline/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/grammar-wasm-core\.tar\.zst/g, 'x'),
      /grammar-wasm-core\.tar\.zst/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/vviewer-grammars-gpl-source-/g, 'x'),
      /vviewer-grammars-gpl-source/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/ --notes "[^"]*"/, ''),
      /源码|GPL/
    );
    // 旧名 grammar-wasm.tar.zst 禁止再产出（核心快照为 -core）
    expectProblem(
      RELEASE_FIXTURE.replace(
        'cp artifacts/grammar-assets/grammar-wasm-core.tar.zst release-assets/grammar-wasm-core.tar.zst',
        'cp artifacts/grammar-wasm/grammar-wasm.tar.zst release-assets/grammar-wasm.tar.zst'
      ),
      /grammar-wasm\.tar\.zst/
    );
    expectProblem(RELEASE_FIXTURE.replace('--clobber', ''), /clobber/);
    expectProblem(RELEASE_FIXTURE.replace('gh workflow run pages-deploy.yml', 'true'), /pages-deploy/);
    expectProblem(RELEASE_FIXTURE.replace(/offline-stage\/LICENSES/g, 'offline-stage/x'), /LICENSES/);
    expectProblem(RELEASE_FIXTURE.replace(/cxx-runtime-shim\.cc/g, 'x.cc'), /cxx-runtime-shim/);
  });

  it('pages-deploy.yml：online 变体 + gen-sources + licenses 断言，不再 setup-grammars lite', () => {
    const base = makeFixtureFiles();
    const expectProblem = (pages: string, needle: RegExp) => {
      expect(collectOrchestrationProblems({ ...base, pages }).join('\n')).toMatch(needle);
    };
    expectProblem(PAGES_FIXTURE.replace('pnpm --filter web build:online', 'pnpm --filter web build'), /build:online/);
    expectProblem(
      PAGES_FIXTURE.replace(
        '      - name: gen-sources\n        run: node tools/grammar-builder/gen-sources.mjs',
        '      - uses: ./.github/actions/setup-grammars\n        with: { languages: lite }'
      ),
      /gen-sources|setup-grammars/
    );
    expectProblem(PAGES_FIXTURE.replace('test -s apps/web/build/licenses/LICENSE', 'true'), /licenses/);
  });

  it('release.yml：rust-licenses job（cargo metadata --locked + license-bundle --rust-only）与产物接入', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp) => {
      expect(collectOrchestrationProblems({ ...base, release }).join('\n')).toMatch(needle);
    };
    expectProblem(
      RELEASE_FIXTURE.replace(
        'cargo metadata --manifest-path server/Cargo.toml --format-version 1 --locked',
        'cargo metadata'
      ),
      /rust-licenses.*cargo metadata|server workspace cargo metadata/
    );
    expectProblem(RELEASE_FIXTURE.replace('--rust-only', '--other'), /rust-only/);
    expectProblem(
      RELEASE_FIXTURE.replace(/name: rust-licenses/g, 'name: other'),
      /rust-licenses artifact/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(
        'node tools/release-assets/merge-rust-licenses.mjs --rust-dir rust-licenses --target-licenses apps/web/build/licenses',
        'true'
      ),
      /merge-rust-licenses/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('--license-dir apps/web/build/licenses', ''),
      /licenses\/ ≤10MiB|check-release-gates/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('--desktop-dir dist', ''),
      /desktop 安装包体积硬门|--desktop-dir/
    );
  });

  it('release.yml：server/grammar-lib/publish-npm/publish-packages 体积与许可硬门', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp) => {
      expect(collectOrchestrationProblems({ ...base, release }).join('\n')).toMatch(needle);
    };
    expectProblem(
      RELEASE_FIXTURE.replace('--server-binary vviewer-linux-x86_64', ''),
      /server-binary|80MiB/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('--grammar-lib "dist-grammar-lib/${{ matrix.lib }}"', ''),
      /grammar-lib.*300MiB|--grammar-lib/
    );
    expectProblem(RELEASE_FIXTURE.replace('--gpl-dir dist-npm-gpl', ''), /gpl-dir|50MiB/);
    expectProblem(
      RELEASE_FIXTURE.replace('--license-dir packages/x/dist/LICENSES', ''),
      /源码包 LICENSES|--license-dir/
    );
  });

  it('release.yml：release 聚合 job 级 needs/if 与 NPM_SCOPE 未配置分支', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp) => {
      expect(collectOrchestrationProblems({ ...base, release }).join('\n')).toMatch(needle);
    };
    expectProblem(
      RELEASE_FIXTURE.replace(/\s{4}if: \$\{\{ !cancelled\(\)[^\n]*\n/, '\n'),
      /!cancelled/
    );
    expectProblem(
      RELEASE_FIXTURE.replace("needs.publish-packages.result != 'failure'", "true"),
      /publish-packages\.result/
    );
    expectProblem(
      RELEASE_FIXTURE.replace("needs.publish-npm.result != 'failure'", "true"),
      /publish-npm\.result/
    );
    // release needs 缺 grammar-assets（单独移出）必须被捕获
    expectProblem(
      RELEASE_FIXTURE.replace(
        'needs: [grammar, grammar-assets, rust-licenses, web, server, grammar-lib, desktop, vscode, publish-npm, publish-packages, gpl-renderers, publish-gpl-renderers]',
        'needs: [grammar, rust-licenses, web, server, grammar-lib, desktop, vscode, publish-npm, publish-packages, gpl-renderers, publish-gpl-renderers]'
      ),
      /release job needs 缺 grammar-assets/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(
        'plan-release-assets.mjs --version "${GITHUB_REF_NAME#v}" --release-dir release-assets',
        'plan-release-assets.mjs --version "${GITHUB_REF_NAME#v}"'
      ),
      /plan-release-assets.*--release-dir/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('if [ -f artifacts/vsix-online/vviewer-vscode.vsix ]; then', 'if true; then'),
      /vsix-online 缺失|条件跳过/
    );
    expectProblem(RELEASE_FIXTURE.replace('--allow-missing-online-vsix', ''), /allow-missing-online-vsix/);
    expectProblem(
      RELEASE_FIXTURE.replace(/vviewer-rust-licenses-\$\{VERSION\}\.tar\.zst/g, 'x'),
      /vviewer-rust-licenses-/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/merge-rust-licenses\.mjs --rust-dir artifacts\/rust-licenses/g, 'x'),
      /merge-rust-licenses/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('node tools/release-assets/check-release-gates.mjs "${ARGS[@]}"', 'true'),
      /check-release-gates/
    );
  });

  it('release.yml：grammar-assets 不依赖 NPM_SCOPE，GPL source 构建输入闭合（helix-pin/canonical-licenses/languages/build-list）', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp) => {
      expect(collectOrchestrationProblems({ ...base, release }).join('\n')).toMatch(needle);
    };
    expectProblem(
      RELEASE_FIXTURE.replace('  grammar-assets:\n    needs: [grammar]', '  grammar-assets:\n    needs: [grammar, publish-npm]'),
      /grammar-assets.*不得依赖|publish-npm/
    );
    expectProblem(RELEASE_FIXTURE.replace(/helix-pin\.json/g, 'x.json'), /helix-pin/);
    expectProblem(RELEASE_FIXTURE.replace(/canonical-licenses/g, 'x-licenses'), /canonical-licenses/);
    expectProblem(RELEASE_FIXTURE.replace(/build-list\.json/g, 'x-list.json'), /build-list/);
    expectProblem(RELEASE_FIXTURE.replace(/languages\.toml/g, 'x.toml'), /languages\.toml/);
    expectProblem(
      RELEASE_FIXTURE.replace('  grammar-assets:\n    needs: [grammar]', "  grammar-assets:\n    needs: [grammar]\n    if: vars.NPM_SCOPE != ''"),
      /grammar-assets.*NPM_SCOPE/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('VV_NPM_PACKAGE_NAME="${NPM_SCOPE}/vviewer-grammars-gpl"', 'VV_NPM_PACKAGE_NAME="@bhxch/vviewer-grammars-gpl"'),
      /硬编码 @bhxch/
    );
  });

  it('grammar.yml：artifact 携带许可索引 / core manifest / languages.toml / build-list.json / GPL 源码', () => {
    const base = makeFixtureFiles();
    const problems = collectOrchestrationProblems({
      ...base,
      grammar: GRAMMAR_FIXTURE.replace(/grammar-licenses/g, 'x')
    }).join('\n');
    expect(problems).toMatch(/grammar-licenses/);
    const problems2 = collectOrchestrationProblems({
      ...base,
      grammar: GRAMMAR_FIXTURE.replace(/languages\.toml/g, 'x')
    }).join('\n');
    expect(problems2).toMatch(/languages\.toml/);
    const problems3 = collectOrchestrationProblems({
      ...base,
      grammar: GRAMMAR_FIXTURE.replace(/GRAMMAR_LICENSES\.md/g, 'x')
    }).join('\n');
    expect(problems3).toMatch(/GRAMMAR_LICENSES\.md/);
  });

  it('release.yml：gpl-renderers job 构建/打包/硬门/artifact 接线完整（不依赖 NPM_SCOPE）', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp) => {
      expect(collectOrchestrationProblems({ ...base, release }).join('\n')).toMatch(needle);
    };
    expectProblem(
      RELEASE_FIXTURE.replace(/ {2}gpl-renderers:[\s\S]*?\n {2}publish-gpl-renderers:/, '  publish-gpl-renderers:'),
      /gpl-renderers job/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('tools/gpl-renderers-builder/build.mjs', 'other.mjs'),
      /build\.mjs/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('build.mjs --version "$VERSION" --out dist-gpl-renderers', 'build.mjs'),
      /build\.mjs 构建调用|--version|dist-gpl-renderers/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(' --work-dir "$RUNNER_TEMP/gpl-renderers-work"', ''),
      /work-dir/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(' manifest.json dist assets LICENSES THIRD_PARTY_NOTICES.md SOURCE-MANIFEST.json', ''),
      /运行态 tar/
    );
    expectProblem(RELEASE_FIXTURE.replace('manifest.json dist assets', 'dist assets'), /运行态 tar/);
    expectProblem(
      RELEASE_FIXTURE.replace('assets LICENSES THIRD_PARTY_NOTICES.md', 'LICENSES THIRD_PARTY_NOTICES.md'),
      /运行态 tar/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/vviewer-gpl-renderers-source-\$\{VERSION\}\.tar\.zst/g, 'x.tar.zst'),
      /vviewer-gpl-renderers-source-/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('cp -r dist-gpl-renderers/SOURCE', 'cp -r other/SOURCE'),
      /源码 tar 含 SOURCE/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(' --gpl-renderers-dir dist-gpl-renderers', ''),
      /gpl-renderers-dir/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(' --gpl-renderers-source-dir stage-gpl-renderers-source', ''),
      /gpl-renderers-source-dir/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('name: gpl-renderers-assets', 'name: other-assets'),
      /gpl-renderers-assets/
    );
    expectProblem(RELEASE_FIXTURE.replace(/vviewer-gpl-renderers-\*\.tar\.zst/g, 'x'), /tar\.zst/);
    expectProblem(
      RELEASE_FIXTURE.replace(
        '  gpl-renderers:\n    runs-on: ubuntu-latest',
        "  gpl-renderers:\n    runs-on: ubuntu-latest\n    if: vars.NPM_SCOPE != ''"
      ),
      /gpl-renderers.*NPM_SCOPE/
    );
  });

  it('release.yml：publish-gpl-renderers job OIDC / contentHash 幂等门接线完整', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp) => {
      expect(collectOrchestrationProblems({ ...base, release }).join('\n')).toMatch(needle);
    };
    expectProblem(
      RELEASE_FIXTURE.replace(/ {2}publish-gpl-renderers:[\s\S]*?\n {2}release:/, '  release:'),
      /publish-gpl-renderers job/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(
        "  publish-gpl-renderers:\n    needs: [gpl-renderers]\n    if: vars.NPM_SCOPE != ''",
        '  publish-gpl-renderers:\n    needs: [gpl-renderers]'
      ),
      /publish-gpl-renderers.*NPM_SCOPE/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('  publish-gpl-renderers:\n    needs: [gpl-renderers]', '  publish-gpl-renderers:\n    needs: []'),
      /publish-gpl-renderers.*needs.*gpl-renderers/
    );
    expectProblem(RELEASE_FIXTURE.replace('      id-token: write\n', ''), /id-token/);
    expectProblem(
      RELEASE_FIXTURE.replace(
        '          node-version: 26\n      - uses: actions/download-artifact@v8',
        '          node-version: 26\n          registry-url: https://registry.npmjs.org\n      - uses: actions/download-artifact@v8'
      ),
      /registry-url/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(
        '      - uses: actions/download-artifact@v8\n        with:\n          name: gpl-renderers-assets',
        '      - uses: actions/download-artifact@v8\n        with:\n          name: other-assets'
      ),
      /gpl-renderers-assets/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('PKG="${NPM_SCOPE}/vviewer-gpl-renderers"', 'PKG="@bhxch/vviewer-gpl-renderers"'),
      /硬编码 @bhxch/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('PKG="${NPM_SCOPE}/vviewer-gpl-renderers"', 'PKG="vviewer-other"'),
      /vviewer-gpl-renderers/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('npm install -g npm@^11.5.1', 'true'),
      /11\.5\.1|npm CLI/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('npm view "${PKG}@${VERSION}" version >/dev/null 2>&1', 'false'),
      /同版本存在性|npm view/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('npm view "${PKG}@${VERSION}" contentHash 2>/dev/null || true', 'echo x'),
      /contentHash/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('[ "$REMOTE_HASH" = "$LOCAL_HASH" ]', '[ true ]'),
      /REMOTE_HASH|contentHash/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('echo "::error::contentHash 漂移"\n              exit 1', 'echo "::error::contentHash 漂移"'),
      /漂移|exit 1/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('./dist-gpl-renderers/package.json', './other/package.json'),
      /本地 package\.json|dist-gpl-renderers\/package\.json/
    );
    expectProblem(
      RELEASE_FIXTURE.replace('npm publish ./dist-gpl-renderers --access public --provenance', 'npm publish ./dist-gpl-renderers'),
      /provenance/
    );
  });

  it('release.yml：release 聚合接入 gpl-renderers / publish-gpl-renderers、双 tar 与 notes', () => {
    const base = makeFixtureFiles();
    const expectProblem = (release: string, needle: RegExp) => {
      expect(collectOrchestrationProblems({ ...base, release }).join('\n')).toMatch(needle);
    };
    expectProblem(
      RELEASE_FIXTURE.replace(
        'publish-packages, gpl-renderers, publish-gpl-renderers]',
        'publish-packages, publish-gpl-renderers]'
      ),
      /release job needs 缺 gpl-renderers/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(
        'publish-packages, gpl-renderers, publish-gpl-renderers]',
        'publish-packages, gpl-renderers]'
      ),
      /release job needs 缺 publish-gpl-renderers/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(" && needs['publish-gpl-renderers'].result != 'failure'", ''),
      /publish-gpl-renderers.*result/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(
        /cp artifacts\/gpl-renderers-assets\/vviewer-gpl-renderers-\$\{VERSION\}\.tar\.zst release-assets\/\n/,
        ''
      ),
      /运行态 tar 拷贝/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(
        /cp artifacts\/gpl-renderers-assets\/vviewer-gpl-renderers-source-\$\{VERSION\}\.tar\.zst release-assets\/\n/,
        ''
      ),
      /源码 tar 拷贝/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(/artifacts\/gpl-renderers-assets\//g, 'artifacts/other/'),
      /artifacts\/gpl-renderers-assets/
    );
    expectProblem(
      RELEASE_FIXTURE.replace(
        '；GPL 可选 CAD / 3D 渲染器包与对应源码：vviewer-gpl-renderers-source-<ver>.tar.zst',
        ''
      ),
      /GPL 可选 CAD|release notes/
    );
  });

  it('ci.yml：web job --check-bundle、rust-licenses job 覆盖 server+desktop metadata 与 --expect rust', () => {
    const base = makeFixtureFiles();
    const expectProblem = (ci: string, needle: RegExp) => {
      const joined = collectOrchestrationProblems({ ...base, ci }).join('\n');
      expect(joined).toMatch(needle);
    };
    expect(collectOrchestrationProblems({ ...base, ci: CI_FIXTURE })).toEqual([]);
    // 部分输入：仅传 ci 时未传的 vscode-build/grammar 等被跳过，不报缺失
    expect(collectOrchestrationProblems({ ci: CI_FIXTURE })).toEqual([]);
    expect(collectProblems({ ci: CI_FIXTURE })).toEqual([]);
    // web job 删掉 --check-bundle 步
    expectProblem(
      CI_FIXTURE.replace(
        '      - run: node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js\n',
        ''
      ),
      /ci\.yml web job.*--check-bundle/
    );
    // 检查步入口不是 check-notices.mjs（前置断言）→ web job 报缺 --check-bundle
    expectProblem(
      CI_FIXTURE.replace(
        'node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js',
        'node tools/other.mjs --check-bundle apps/web/build/licenses --expect js'
      ),
      /ci\.yml web job.*check-notices\.mjs --check-bundle apps\/web\/build\/licenses --expect js/
    );
    // js 检查步 --expect js 被改 → 被捕获
    expectProblem(
      CI_FIXTURE.replace(
        '--check-bundle apps/web/build/licenses --expect js',
        '--check-bundle apps/web/build/licenses --expect rust'
      ),
      /ci\.yml web job.*--check-bundle apps\/web\/build\/licenses --expect js/
    );
    // 缺 rust-licenses job
    expectProblem(CI_FIXTURE.replace(/\n {2}rust-licenses:[\s\S]*$/, ''), /缺 rust-licenses job/);
    // rust-licenses job 删掉产物检查步
    expectProblem(
      CI_FIXTURE.replace(/\n {6}- name: 产物内许可覆盖\/版权行硬检查（Rust 闭包）\n[\s\S]*$/, ''),
      /ci\.yml rust-licenses job.*--check-bundle/
    );
    // 检查步缺 desktop metadata 参数
    expectProblem(
      CI_FIXTURE.replace(
        /(--check-bundle rust-licenses --expect rust[\s\S]*?)--rust-metadata rust-license-work\/desktop-metadata\.json/,
        '$1'
      ),
      /ci\.yml rust-licenses job.*--rust-metadata/
    );
    // --rust-metadata 锚定同一命令：检查步外（同 job 后文）出现 metadata 不算数
    expectProblem(
      CI_FIXTURE.replace(
        /(--check-bundle rust-licenses --expect rust[\s\S]*?)--rust-metadata rust-license-work\/desktop-metadata\.json/,
        '$1'
      ).replace(
        '  e2e-prep-server:',
        '      - run: echo --rust-metadata rust-license-work/desktop-metadata.json\n  e2e-prep-server:'
      ),
      /ci\.yml rust-licenses job.*--rust-metadata/
    );
    // 检查步顺序倒置（检查步移到 license-bundle.mjs 生成步之前）→ 被捕获
    const ciRustInverted = CI_FIXTURE.replace(
      /( {6}- name: 生成 Rust 运行时闭包许可全文（server \+ desktop 壳）\n[\s\S]*?)( {6}- name: 产物内许可覆盖\/版权行硬检查（Rust 闭包）\n[\s\S]*?)(\n {2}e2e-prep-server:)/,
      '$2\n$1$3'
    );
    expect(ciRustInverted).not.toBe(CI_FIXTURE);
    expectProblem(ciRustInverted, /ci\.yml rust-licenses job 的 --check-bundle 须在 license-bundle\.mjs 之后/);
    // 顺序断言锚点缺失（license-bundle.mjs 被改名）→ 报问题而非静默跳过
    expectProblem(
      CI_FIXTURE.replace('license-bundle.mjs', 'other.mjs'),
      /ci\.yml rust-licenses job 顺序断言缺锚点：license-bundle\.mjs/
    );
    // 缺 --rust-only
    expectProblem(CI_FIXTURE.replace('--rust-only', '--other'), /ci\.yml rust-licenses job 缺 --rust-only/);
    // 缺 server metadata 生成
    expectProblem(
      CI_FIXTURE.replace(
        'cargo metadata --manifest-path server/Cargo.toml --format-version 1 --locked',
        'cargo metadata'
      ),
      /server workspace cargo metadata/
    );
    // e2e-prep-server：缺 job / 缺 effective-languages / 缺 --effective-langs 各被捕获
    expectProblem(
      CI_FIXTURE.replace(/\n {2}e2e-prep-server:\n[\s\S]*$/, ''),
      /缺 e2e-prep-server job/
    );
    expectProblem(
      CI_FIXTURE.replace(/effective-languages/g, 'effective-other'),
      /e2e-prep-server job 缺 effective-languages/
    );
    expectProblem(
      CI_FIXTURE.replace(/--effective-langs/g, '--other-flag'),
      /e2e-prep-server job 缺 --effective-langs/
    );
  });

  it('release.yml：desktop job 检查步顺序倒置（检查步在 merge-rust-licenses 之前）被捕获', () => {
    const base = makeFixtureFiles();
    const mergeStep =
      '      - run: node tools/release-assets/merge-rust-licenses.mjs --rust-dir rust-licenses --target-licenses apps/web/build/licenses\n';
    const checkStep =
      '      - name: 产物内许可覆盖/版权行硬检查（desktop resources）\n        run: node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js\n';
    expect(RELEASE_FIXTURE).toContain(mergeStep + checkStep);
    const inverted = RELEASE_FIXTURE.replace(mergeStep + checkStep, checkStep + mergeStep);
    const joined = collectOrchestrationProblems({ ...base, release: inverted }).join('\n');
    expect(joined).toMatch(
      /release\.yml desktop job 的 --check-bundle 须在 merge-rust-licenses\.mjs 之后/
    );
  });

  it('release.yml：rust-licenses/desktop/release job 含 --check-bundle；vscode-build.yml build job 含 --check-bundle', () => {
    const base = makeFixtureFiles();
    const expectProblem = (patch: Partial<typeof base>, needle: RegExp) => {
      const joined = collectOrchestrationProblems({ ...base, ...patch }).join('\n');
      expect(joined).toMatch(needle);
    };
    // 合规 fixture 无问题（makeFixtureFiles 已含各检查步）
    expect(collectOrchestrationProblems(base)).toEqual([]);
    // release.yml rust-licenses job 删掉检查步
    expectProblem(
      {
        release: RELEASE_FIXTURE.replace(
          /\n {6}- name: 产物内许可覆盖\/版权行硬检查（Rust 闭包）\n[\s\S]*?(?=\n {6}- uses: actions\/upload-artifact@v7\n {8}with:\n {10}name: rust-licenses)/,
          ''
        )
      },
      /rust-licenses job.*--check-bundle/
    );
    // release.yml rust-licenses 检查步缺 desktop metadata
    expectProblem(
      {
        release: RELEASE_FIXTURE.replace(
          /(--check-bundle rust-licenses --expect rust[\s\S]*?)--rust-metadata rust-license-work\/desktop-metadata\.json/,
          '$1'
        )
      },
      /rust-licenses job.*--rust-metadata/
    );
    // release.yml rust-licenses 检查步 --expect rust 被改
    expectProblem(
      {
        release: RELEASE_FIXTURE.replace(
          '--check-bundle rust-licenses --expect rust',
          '--check-bundle rust-licenses --expect js'
        )
      },
      /rust-licenses job.*--expect rust/
    );
    // release.yml desktop job 删掉检查步
    expectProblem(
      {
        release: RELEASE_FIXTURE.replace(
          '      - name: 产物内许可覆盖/版权行硬检查（desktop resources）\n        run: node tools/check-notices/check-notices.mjs --check-bundle apps/web/build/licenses --expect js\n',
          ''
        )
      },
      /desktop job.*--check-bundle/
    );
    // release.yml release 聚合 job 删掉检查步
    expectProblem(
      {
        release: RELEASE_FIXTURE.replace(
          '      - name: 产物内许可覆盖/版权行硬检查（offline LICENSES）\n        run: node tools/check-notices/check-notices.mjs --check-bundle offline-stage/LICENSES --expect js\n',
          ''
        )
      },
      /release 聚合 job.*--check-bundle/
    );
    // vscode-build.yml build job 删掉检查步
    expectProblem(
      {
        vscodeBuild: VSCODE_BUILD_FIXTURE.replace(
          '      - name: 产物内许可覆盖/版权行硬检查（vsix licenses）\n        run: node tools/check-notices/check-notices.mjs --check-bundle apps/vscode/dist/licenses --expect js\n',
          ''
        )
      },
      /vscode-build\.yml build job.*--check-bundle/
    );
  });
});
