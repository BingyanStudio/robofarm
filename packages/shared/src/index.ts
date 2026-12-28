// 主入口: 全部模块。具名 re-export 保证 tsc 产物静态可分析。
export { GAME_VERSION } from './version';
export {
  TIMEOUT_MS,
  LOAD_TIMEOUT_MS,
  MAX_WATER,
  DEFAULT_MAX_TURNS,
  TURN_INTERVAL_MS,
  TURN_INTERVALS_MS,
  START_MONEY,
  MAX_ENERGY,
  CHARGE_GAIN,
  HARVEST_ROW_COL_COST,
  WATER_ROW_COL_COST,
  INTERCEPT_ROW_COL_COST,
  CHANGE_TILE_COST,
  FERTILIZE_COST,
  FERTILIZE_ROW_COL_COST,
  FERTILIZE_GAIN,
  MAX_LOG_LINES,
  MAX_LOGS_PER_TURN,
  INITIAL_TILE_FERTILITY,
  MAX_TILE_FERTILITY,
} from './config';
export type {
  Position,
  InternalOperation,
  TileInfo,
  CropInfo,
  DroneInfo,
  GameInfo,
  PlayerView,
  CropData,
  Tile,
  DroneState,
  PlayerState,
  WorldState,
  SnapshotTile,
  SnapshotDrone,
  SnapshotPlayer,
  SnapshotState,
  GameResult,
  GameEvent,
  GameMode,
  Frame,
} from './types';
export { TileType, CropType, CropState } from './types';
export { normalizeOp } from './ops';
export type { NormalizeResult } from './ops';
export {
  TILES,
  CROPS,
  BaseTile,
  BaseCrop,
  isCropType,
  cropConfig,
  cropInfo,
  plantableTiles,
  CHANGEABLE_TILE_TYPES,
  isChangeableTileType,
  createCropData,
} from './registry';
export type { TileTypeConfig, CropTypeConfig } from './registry';
export {
  SINGLE_WIDTH,
  SINGLE_HEIGHT,
  COMBAT_WIDTH,
  COMBAT_HEIGHT,
  mirrorPosition,
  createSingleWorld,
  createSingleWorldFromMap,
  createCombatWorld,
  isOwnHalf,
  isOwnHalfAt,
  inBounds,
  tileAt,
  samePos,
  orthNeighbors,
  placeCrop,
  isWater,
} from './maps';
export {
  CLASSIC_SINGLE_CHALLENGE,
  SINGLE_CHALLENGE,
  SINGLE_CHALLENGES,
  singleChallengeById,
} from './single-challenge';
export type { SingleChallenge } from './single-challenge';
export { medalForRank } from './profile';
export {
  WEATHER_TYPES,
  WEATHER_LABELS,
  isWeatherType,
  weatherAt,
  normalizeWeatherForecast,
} from './weather';
export type { WeatherType, WeatherInfo } from './weather';
export { LIMITED_MAP_CHARS, tileTypeFromChar } from './limited-challenge';
export type {
  LimitedChallengeKind,
  LimitedChallengeSnapshot,
  LimitedChallengeCurrent,
} from './limited-challenge';
export type {
  ProfileMedal,
  ProfileUser,
  ProfileChallengePeriod,
  ProfileChallengeResult,
  ProfileChallengeHistoryEntry,
  ProfileChallengeEntry,
  ProfileSingleSummary,
  ProfileCombatSummary,
  ProfileResponse,
} from './profile';
export {
  TUTORIAL_LEVELS,
  TUTORIAL_LEVEL_MAP,
  MAIN_TUTORIAL_LEVELS,
  tutorialLevel,
  tutorialUnlocked,
  nextMainTutorialLevel,
  createTutorialWorld,
  evaluateTutorialGoal,
} from './tutorials';
export type { TutorialLevel, TutorialGoal, TutorialGoalResult, PrePlacedCrop } from './tutorials';
export { toLocal, fromLocal, buildPlayerView, snapshotOf, findDroneAt } from './view';
export {
  playerApiFactory,
  DroneOperation,
  Move,
  Teleport,
  NewDrone,
  Plant,
  CollectWater,
  Water,
  Harvest,
  Clear,
  Intercept,
  Charge,
  HarvestRow,
  HarvestCol,
  WaterRow,
  WaterCol,
  InterceptRow,
  InterceptCol,
  PlantRow,
  PlantCol,
  ChangeTile,
  Fertilize,
  FertilizeRow,
  FertilizeCol,
  OPS,
} from './player-api';
export type { PlayerApi, PlayerConsole } from './player-api';
export { stepTurn } from './engine';
export type { DroneAction } from './engine';
export { GameController } from './game-controller';
export {
  ReplayRecorder,
  wrapProgramForReplay,
  replayEvents,
  makeScriptedPlayer,
  replayVersionMismatch,
} from './replay';
export type { ReplayFile, ReplayRound, ReplayDroneOp, ReplayPlayerConfig } from './replay';
export type {
  PlayerProgram,
  PlayerTurnResult,
  GamePlayer,
  GameControllerOptions,
  TurnArbitrationEntry,
} from './game-controller';
export {
  compilePlayerCode,
  setWasmUrl,
  setWasmModule,
  ESBUILD_WASM_VERSION,
  esbuildWasmMatchesVersion,
  isCompilerInitialized,
  compilerState,
  prewarmCompiler,
} from './compile';
export type { CompileResult, CompileError } from './compile';
export {
  DOC_OPERATIONS,
  DOC_FUNCTIONS,
  DOC_TYPES,
  DOC_RULES,
  DOC_OVERVIEW,
  DOC_SECTIONS,
  cropDocEntries,
  tileDocEntries,
  sectionMarkdown,
} from './docs';
export { DOC_SCENES, docSceneById, docSceneCodeFor, simulateDocScene } from './doc-scenes';
export type { DocScene, DocSceneSnippet, SimulatedDocScene } from './doc-scenes';
export { API_DOC_GROUPS, API_DOC_CONVENTIONS, apiDocsMarkdown, llmTxt } from './api-docs';
export type { ApiDocGroup, ApiDocEndpoint, ApiDocResponse } from './api-docs';
export type {
  DocEntry,
  DocSection,
  DocParagraphSection,
  DocSectionId,
  DocFact,
  DocFactChip,
  DocFactMetric,
  DocFactTone,
} from './docs';
