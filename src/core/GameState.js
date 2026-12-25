export const GameState = Object.freeze({
  BOOT: 'BOOT',
  LOADING: 'LOADING',
  MAIN_MENU: 'MAIN_MENU',
  LOBBY: 'LOBBY',
  COUNTDOWN: 'COUNTDOWN',
  MATCH_START: 'MATCH_START',
  DEPLOYMENT: 'DEPLOYMENT',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  RESULTS: 'RESULTS',
});

export const VALID_TRANSITIONS = Object.freeze({
  [GameState.BOOT]: [GameState.LOADING],
  [GameState.LOADING]: [GameState.MAIN_MENU],
  [GameState.MAIN_MENU]: [GameState.LOBBY, GameState.MATCH_START, GameState.LOADING],
  [GameState.LOBBY]: [GameState.MAIN_MENU, GameState.COUNTDOWN, GameState.MATCH_START],
  [GameState.COUNTDOWN]: [GameState.MAIN_MENU, GameState.LOBBY, GameState.MATCH_START],
  [GameState.MATCH_START]: [GameState.DEPLOYMENT, GameState.PLAYING],
  [GameState.DEPLOYMENT]: [GameState.PLAYING, GameState.PAUSED, GameState.RESULTS],
  [GameState.PLAYING]: [GameState.PAUSED, GameState.RESULTS, GameState.MAIN_MENU, GameState.MATCH_START],
  [GameState.PAUSED]: [GameState.PLAYING, GameState.DEPLOYMENT, GameState.MAIN_MENU, GameState.MATCH_START],
  [GameState.RESULTS]: [GameState.MAIN_MENU, GameState.LOBBY, GameState.MATCH_START],
});
