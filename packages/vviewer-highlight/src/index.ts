export {
  expandQuery,
  expandQueryAsync,
  queryInheritParents,
  type AsyncQuerySource,
  type ExpandedQuery,
  type QueryAssets,
  type QueryFile,
  type QueryResolveContext,
} from './queries';
export { detectLanguage, detectableLanguageNames, queryDirAliasesForGrammar } from './langdetect';
export {
  CAPTURE_CLASS_PREFIX,
  CAPTURE_VAR_PREFIX,
  CODE_CAPTURES,
  captureToCssClass,
  captureToCssVar,
  resolveCapture,
  resolveCaptureClass,
  themeToCssVars,
  type ThemeStyle,
  type ThemeTable,
} from './theme';
export {
  assignIntervalsToLines,
  escapeHtml,
  flattenIntervals,
  lineOf,
  mergeChunkLines,
  overlaySearchHits,
  renderLineHtml,
  splitHighlightedLines,
  type LineAssignment,
  type LineSeg,
  type SearchHitOverlayOptions,
} from './lines';
export type {
  HighlightChunk,
  HighlightContext,
  HighlightInterval,
  HighlightRequest,
  HighlightResponse,
  OutlineEntry,
  OutlineRequest,
  OutlineResponse,
} from './types';
export { pairsToOutline, type OutlineCapture, type OutlineMatch } from './outline';
export {
  TreeSitterEngine,
  deriveQueriesBaseFromEntryBase,
  resolveQueriesBaseFromMap,
  type EngineInitProgress,
  type EngineOptions,
  type GrammarTable,
  type HighlightResult,
  type OutlineResult,
  type VirtualQueries,
} from './core-parse';
export { HighlightClient, HighlightCanceledError } from './client';
export {
  HIGHLIGHT_ERROR_CODES,
  isHighlightErrorCode,
  themeValidateFailure,
  type HighlightErrorCode,
  type ThemeValidateErrorCode,
  type ThemeValidateFailure
} from './errors';
export {
  colorsToUiVars,
  TEXTMATE_TO_CAPTURE,
  themeKind,
  tokenColorsToThemeTable,
  validateVscodeTheme,
  type VscodeThemeJson,
} from './vscode';
export {
  matchIconTheme,
  normalizeIconTheme,
  validateVscodeIconTheme,
  VSCODE_LANG_EXT,
  type IconGlyph,
  type IconThemeFont,
  type NormalizedIconTheme,
} from './vscodeIcon';
export {
  createHandler,
  initWorker,
  serveWorker,
  type InitMessage,
  type InitProgressFrame,
  type WorkerInit
} from './worker';
