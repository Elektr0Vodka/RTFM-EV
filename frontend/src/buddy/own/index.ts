/**
 * RTFM-EV's own buddies: ElektroVodka, Sarkasper and Richard. One family of
 * small 3D characters built from code, sharing a rig, movements and options.
 * See `README.md` in this folder for the parts and how they fit.
 */
export { EvBuddy, type EvBuddyConfig, type EvCalmMode, type EvLookWith } from './evBuddy';
export {
  EvAnimator,
  type EvActivity,
  type EvEvent,
  type EvFrame,
  type EvNotice,
  type EvPace,
  type EvPoint,
  type EvStep,
  type EvWander,
} from './evAnimator';
export {
  EV_CHARACTER_IDS,
  EV_CHARACTERS,
  evFaceStyleOf,
  isEvCharacterId,
  type EvCharacter,
  type EvCharacterId,
} from './evCharacters';
export {
  EV_PRESET_FORMAT,
  EV_PRESET_LIMITS,
  EV_PRESET_OPTION_RULES,
  evPresetOf,
  loadEvPreset,
  parseEvPreset,
  type EvPresetResult,
} from './evPreset';
export { EV_ACTION_NAMES, EV_ACTIONS, type EvActionName, type EvClipParams } from './evClips';
export {
  evCellsFromPixels,
  evCellText,
  evPlaceFace,
  type EvCellFrame,
  type EvCellRect,
} from './evCells';
export { evFeetPoint, evFrameSize, evTapOffset } from './evDims';
export {
  decodeEvCustomBuddy,
  encodeEvCustomBuddy,
  EV_CUSTOM_LIMITS,
  EV_EDITOR_BASES,
  EV_EDITOR_FIELDS,
  EV_EDITOR_GROUPS,
  evCharacterOf,
  newEvCustomBuddy,
  parseEvCustomBuddy,
  randomEvOptions,
  type EvCustomBuddy,
  type EvEditorField,
  type EvEditorGroup,
  type EvEditorKey,
} from './evEditor';
export {
  EV_EXPRESSIONS,
  EV_EYE_SHAPES,
  EV_FACE_COLS,
  EV_FACE_ROWS,
  evFaceLines,
  layoutEvFace,
  type EvExpression,
  type EvFaceGrid,
  type EvFaceState,
  type EvFaceStyle,
} from './evFace';
export {
  EV_ANTENNAS,
  EV_BALLOONS,
  EV_DEFAULT_OPTIONS,
  EV_GLASSES,
  EV_HAND_ITEMS,
  EV_HAIR_STYLES,
  EV_HEADWEAR,
  EV_MOUSTACHE_STYLES,
  EV_MUGS,
  EV_NECKWEAR,
  EV_OUTLINES,
  EV_SHOES,
  EV_TEXT_LIMITS,
  EV_TOPS,
  evPropsOf,
  normaliseEvOptions,
  type EvOptions,
} from './evOptions';
export {
  EV_CASE_COLOURS,
  EV_HAIR_COLOURS,
  EV_ITEM_COLOURS,
  EV_SCREEN_COLOURS,
  EV_TOP_COLOURS,
  EV_TROUSER_COLOURS,
} from './evPalette';
