// catalogs/en.ts — en 目录聚合（zh-CN.ts 同构：显式 spread 全部域文件 +
// MESSAGE_PACKS）。键集必须与 zh 全等（聚合机检 ③）、逐 key 占位符集合相等（④）。
import { messages as settings } from './en/settings';
import { messages as a11y } from './en/a11y';
import { messages as shell } from './en/shell';
import { messages as tabs } from './en/tabs';
import { messages as tree } from './en/tree';
import { messages as quickopen } from './en/quickopen';
import { messages as viewer } from './en/viewer';
import { messages as errors } from './en/errors';
import { messages as mounts } from './en/mounts';
import { messages as git } from './en/git';
import { messages as search } from './en/search';
import { messages as notice } from './en/notice';
import { messages as hex } from './en/hex';
import { messages as doc } from './en/doc';
import { messages as text } from './en/text';
import { messages as lightbox } from './en/lightbox';
import { messages as sanitize } from './en/sanitize';
import { messages as av } from './en/av';
import { messages as md } from './en/md';

/** domain→pack 记录（聚合机检逐域面；与 zh 同构） */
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
