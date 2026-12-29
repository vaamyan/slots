export type SymbolId =
  | 'TROPHY'
  | 'BALL'
  | 'BOOTS'
  | 'GLOVES'
  | 'JERSEY'
  | 'MEDAL'
  | 'SHIELD';

export const ALL_SYMBOLS: readonly SymbolId[] = [
  'TROPHY',
  'BALL',
  'BOOTS',
  'GLOVES',
  'JERSEY',
  'MEDAL',
  'SHIELD',
] as const;

export const REEL_COUNT = 5;
export const ROW_COUNT = 3;

export type GridPosition = [col: number, row: number];

export interface StrikerKick {
  position: GridPosition;
  newSymbol: SymbolId;
  multiplier: number;
}

export interface StrikerFeature {
  kicks: StrikerKick[];
  finalMatrix: SymbolId[][];
  totalMultiplier: number;
}

export interface SpinRequest {
  bet: number;
}

export interface SpinResponse {
  roundId: string;
  matrix: SymbolId[][];
  strikerFeature: StrikerFeature | null;
  totalWin: number;
  winLines: WinLine[];
  winningPositions: GridPosition[];
  bonusTriggered: boolean;
  balance: number;
}

export interface WinLine {
  lineId: number;
  symbol: SymbolId;
  count: number;
  payout: number;
  positions: GridPosition[];
}

export interface InitResponse {
  balance: number;
  availableBets: number[];
  defaultBet: number;
  initialMatrix: SymbolId[][];
  targetRtpPercent: number;
}

export type PenaltyZoneId =
  | 'TOP_LEFT'
  | 'TOP_CENTER'
  | 'TOP_RIGHT'
  | 'BOTTOM_LEFT'
  | 'BOTTOM_CENTER'
  | 'BOTTOM_RIGHT';

export interface PenaltyZoneConfig {
  id: PenaltyZoneId;
  label: string;
  multiplier: number;
}

export interface PenaltyBonusStart {
  shotsTotal: number;
  bet: number;
  zones: PenaltyZoneConfig[];
}

export interface PenaltyShotResponse {
  targetZone: PenaltyZoneId;
  keeperDiveZone: PenaltyZoneId;
  isGoal: boolean;
  perfectShot: boolean;
  shotWin: number;
  totalBonusWin: number;
  shotsRemaining: number;
  balance: number;
}

export type GamblePick = 'GOLD' | 'EMERALD';

export interface GambleResponse {
  pick: GamblePick;
  result: GamblePick;
  won: boolean;
  currentWin: number;
  balance: number;
  canDoubleAgain: boolean;
}
