// remotePolicy.ts — webview 侧远程资产开关（Task 12）。
//
// 离线变体 / 非联网态绝不发起 ensure 请求；默认 online。main.ts 在模块初始化时
// 依构建变体（currentBuildVariant）注入一次；测试可显式 setRemoteAssetPolicy 覆盖，
// 传 null 还原缺省（online）。
export type RemoteAssetPolicy = 'online' | 'offline';

const DEFAULT_POLICY: RemoteAssetPolicy = 'online';
let policy: RemoteAssetPolicy = DEFAULT_POLICY;

export function getRemoteAssetPolicy(): RemoteAssetPolicy {
  return policy;
}

/** 设置策略；null 还原缺省 online。未知值同样回落 online（不静默禁能）。 */
export function setRemoteAssetPolicy(next: RemoteAssetPolicy | null): void {
  policy = next === 'offline' ? 'offline' : 'online';
}

export function isRemoteAssetsEnabled(): boolean {
  return policy === 'online';
}
