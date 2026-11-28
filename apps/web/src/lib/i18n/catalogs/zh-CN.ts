// catalogs/zh-CN.ts — zh 目录聚合（D5）：显式 spread 全部域文件（禁通配/动态
// 注入——spread 静默覆盖同名 key 时总计数必不等，由 catalogs.aggregate.test.ts
// 机检 ① 锁死）。MESSAGE_PACKS（domain→pack 记录）供聚合机检逐域计数与首段锁
// （②）。Task 4-10 逐域追加：新增域文件 import + MESSAGE_PACKS/messages 两处登记。
// 本文件是「禁直读 catalogs」ESLint 规则（D6，Task 10 激活）在 i18n 包内的
// 豁免点之一；消费方一律经 ../core（纯）或 ../index.svelte（响应式）。
import { messages as settings } from './zh-CN/settings';
import { messages as a11y } from './zh-CN/a11y';
import { messages as shell } from './zh-CN/shell';
import { messages as tabs } from './zh-CN/tabs';
import { messages as tree } from './zh-CN/tree';
import { messages as quickopen } from './zh-CN/quickopen';
import { messages as viewer } from './zh-CN/viewer';
import { messages as errors } from './zh-CN/errors';
import { messages as mounts } from './zh-CN/mounts';
import { messages as git } from './zh-CN/git';
import { messages as search } from './zh-CN/search';
import { messages as notice } from './zh-CN/notice';
import { messages as hex } from './zh-CN/hex';
import { messages as doc } from './zh-CN/doc';
import { messages as text } from './zh-CN/text';
import { messages as lightbox } from './zh-CN/lightbox';
import { messages as sanitize } from './zh-CN/sanitize';
import { messages as av } from './zh-CN/av';
import { messages as md } from './zh-CN/md';

/** domain→pack 记录（聚合机检逐域面；键序即注册序，无运行时注入层——单 app 直读目录） */
export const MESSAGE_PACKS = {
  settings,
  a11y,
  shell,
  tabs,
  tree,
  quickopen,
  viewer,
  errors,
  mounts,
  git,
  search,
  notice,
  hex,
  doc,
  text,
  lightbox,
  sanitize,
  av,
  md
} as const;

export const messages = {
  ...settings,
  ...a11y,
  ...shell,
  ...tabs,
  ...tree,
  ...quickopen,
  ...viewer,
  ...errors,
  ...mounts,
  ...git,
  ...search,
  ...notice,
  ...hex,
  ...doc,
  ...text,
  ...lightbox,
  ...sanitize,
  ...av,
  ...md
} as const;
