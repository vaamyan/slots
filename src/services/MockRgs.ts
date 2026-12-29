import {
  GamblePick,
  GambleResponse,
  GridPosition,
  InitResponse,
  PenaltyBonusStart,
  PenaltyShotResponse,
  PenaltyZoneConfig,
  PenaltyZoneId,
  REEL_COUNT,
  ROW_COUNT,
  SpinRequest,
  SpinResponse,
  StrikerFeature,
  StrikerKick,
  SymbolId,
  WinLine,
} from '../types/rgs';

interface WeightedSymbol {
  id: SymbolId;
  weight: number;
}

interface InternalZoneConfig extends PenaltyZoneConfig {
  maxGoalChance: number;
}

const SYMBOL_WEIGHTS: readonly WeightedSymbol[] = [
  { id: 'SHIELD', weight: 26 },
  { id: 'MEDAL', weight: 24 },
  { id: 'JERSEY', weight: 20 },
  { id: 'GLOVES', weight: 14 },
  { id: 'BOOTS', weight: 8 },
  { id: 'TROPHY', weight: 3 },
  { id: 'BALL', weight: 5 },
];

const TOTAL_WEIGHT = SYMBOL_WEIGHTS.reduce((sum, entry) => sum + entry.weight, 0);

const PAYLINES: readonly (readonly [number, number, number, number, number])[] = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
];

const PAYTABLE: Readonly<Record<SymbolId, Readonly<Record<3 | 4 | 5, number>>>> = {
  TROPHY: { 3: 5.0, 4: 15.0, 5: 45.0 },
  BOOTS: { 3: 2.0, 4: 6.0, 5: 19.0 },
  GLOVES: { 3: 1.4, 4: 4.2, 5: 12.0 },
  JERSEY: { 3: 1.0, 4: 2.7, 5: 7.5 },
  MEDAL: { 3: 0.65, 4: 1.7, 5: 4.8 },
  SHIELD: { 3: 0.5, 4: 1.2, 5: 3.5 },
  BALL: { 3: 1.0, 4: 3.0, 5: 10.0 },
};

const PENALTY_ZONES: readonly InternalZoneConfig[] = [
  { id: 'TOP_LEFT', label: 'TOP LEFT', multiplier: 5.0, maxGoalChance: 0.5 },
  { id: 'TOP_CENTER', label: 'TOP BAR', multiplier: 3.2, maxGoalChance: 0.72 },
  { id: 'TOP_RIGHT', label: 'TOP RIGHT', multiplier: 5.0, maxGoalChance: 0.5 },
  { id: 'BOTTOM_LEFT', label: 'LOW LEFT', multiplier: 3.5, maxGoalChance: 0.68 },
  { id: 'BOTTOM_CENTER', label: 'CENTER', multiplier: 2.5, maxGoalChance: 0.84 },
  { id: 'BOTTOM_RIGHT', label: 'LOW RIGHT', multiplier: 3.5, maxGoalChance: 0.68 },
];

const STRIKER_TRIGGER_CHANCE = 0.075;
const PENALTY_SHOTS_PER_BONUS = 3;
const TARGET_RTP_PERCENT = 86.5;
const GAMBLE_WIN_PROBABILITY = 0.48;
const MAX_GAMBLE_STEPS = 5;

export const BUY_STRIKER_COST_MULT = 3;
export const BUY_PENALTY_COST_MULT = 8;

const AVAILABLE_BETS = [1, 2, 5, 10, 20, 50, 100];
const DEFAULT_BET = 10;
const INITIAL_BALANCE = 1000;
const SIMULATED_LATENCY_MS = 260;

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

interface ActivePenaltySession {
  bet: number;
  shotsRemaining: number;
  totalBonusWin: number;
}

export class MockRgs {
  private balance = INITIAL_BALANCE;
  private roundCounter = 0;
  private activeBonus: ActivePenaltySession | null = null;
  private gamblePot = 0;
  private gambleStepsUsed = 0;

  public async init(): Promise<InitResponse> {
    await this.delay(60);
    return {
      balance: this.balance,
      availableBets: [...AVAILABLE_BETS],
      defaultBet: DEFAULT_BET,
      initialMatrix: this.generateMatrix(),
      targetRtpPercent: TARGET_RTP_PERCENT,
    };
  }

  public getGamblePot(): number {
    return this.gamblePot;
  }

  public clearGamblePot(): void {
    this.gamblePot = 0;
    this.gambleStepsUsed = 0;
  }

  public async spin(bet: number, buyStriker = false): Promise<SpinResponse> {
    const request: SpinRequest = { bet };
    if (!Number.isFinite(request.bet) || request.bet <= 0) {
      throw new Error('Bet must be greater than 0.');
    }

    const totalCost = buyStriker ? roundCurrency(request.bet * BUY_STRIKER_COST_MULT) : request.bet;
    if (totalCost > this.balance) {
      throw new Error(`Insufficient balance (need $${totalCost.toFixed(2)}).`);
    }

    this.clearGamblePot();
    this.balance = roundCurrency(this.balance - totalCost);
    await this.delay(SIMULATED_LATENCY_MS);

    const matrix = this.generateMatrix();
    const shouldTriggerStriker = buyStriker || Math.random() < STRIKER_TRIGGER_CHANCE;
    const strikerFeature = shouldTriggerStriker ? this.buildStrikerFeature(matrix) : null;
    const evaluationMatrix = strikerFeature ? strikerFeature.finalMatrix : matrix;

    const evaluated = this.evaluateMatrix(evaluationMatrix, request.bet);
    const multiplier = strikerFeature ? strikerFeature.totalMultiplier : 1;
    const scaledLines: WinLine[] = evaluated.winLines.map((line) => ({
      ...line,
      payout: roundCurrency(line.payout * multiplier),
    }));
    const totalWin = roundCurrency(scaledLines.reduce((acc, line) => acc + line.payout, 0));

    this.balance = roundCurrency(this.balance + totalWin);
    this.roundCounter += 1;

    if (totalWin > 0 && !evaluated.bonusTriggered) {
      this.gamblePot = totalWin;
      this.gambleStepsUsed = 0;
    }

    return {
      roundId: `VEGAS-${String(this.roundCounter).padStart(6, '0')}`,
      matrix,
      strikerFeature,
      totalWin,
      winLines: scaledLines,
      winningPositions: evaluated.winningPositions,
      bonusTriggered: evaluated.bonusTriggered,
      balance: this.balance,
    };
  }

  public async startPenaltyBonus(bet: number, chargeBuyCost = false): Promise<PenaltyBonusStart> {
    if (chargeBuyCost) {
      const cost = roundCurrency(bet * BUY_PENALTY_COST_MULT);
      if (cost > this.balance) {
        throw new Error(`Insufficient balance (need $${cost.toFixed(2)}).`);
      }
      this.balance = roundCurrency(this.balance - cost);
    }

    this.clearGamblePot();
    await this.delay(90);
    this.activeBonus = {
      bet,
      shotsRemaining: PENALTY_SHOTS_PER_BONUS,
      totalBonusWin: 0,
    };

    return {
      shotsTotal: PENALTY_SHOTS_PER_BONUS,
      bet,
      zones: PENALTY_ZONES.map(({ id, label, multiplier }) => ({ id, label, multiplier })),
    };
  }

  public getBalance(): number {
    return this.balance;
  }

  public async shootPenalty(
    targetZone: PenaltyZoneId,
    precision: number,
  ): Promise<PenaltyShotResponse> {
    if (!this.activeBonus || this.activeBonus.shotsRemaining <= 0) {
      throw new Error('No active penalty bonus session.');
    }

    await this.delay(100);

    const clampedPrecision = Math.max(0, Math.min(1, precision));
    const zoneConfig =
      PENALTY_ZONES.find((zone) => zone.id === targetZone) ?? PENALTY_ZONES[0]!;

    const precisionFactor =
      clampedPrecision >= 0.72 ? 1.0 : clampedPrecision >= 0.42 ? 0.75 : 0.35;
    const goalChance = zoneConfig.maxGoalChance * precisionFactor;
    const isGoal = Math.random() < goalChance;
    const perfectShot = isGoal && clampedPrecision >= 0.86;

    const otherZones = PENALTY_ZONES.map((z) => z.id).filter((id) => id !== targetZone);
    const keeperDiveZone = isGoal
      ? (otherZones[Math.floor(Math.random() * otherZones.length)] ?? 'BOTTOM_CENTER')
      : targetZone;

    const shotWin = isGoal
      ? roundCurrency(this.activeBonus.bet * zoneConfig.multiplier)
      : 0;

    this.activeBonus.shotsRemaining -= 1;
    this.activeBonus.totalBonusWin = roundCurrency(this.activeBonus.totalBonusWin + shotWin);
    this.balance = roundCurrency(this.balance + shotWin);

    const response: PenaltyShotResponse = {
      targetZone,
      keeperDiveZone,
      isGoal,
      perfectShot,
      shotWin,
      totalBonusWin: this.activeBonus.totalBonusWin,
      shotsRemaining: this.activeBonus.shotsRemaining,
      balance: this.balance,
    };

    if (this.activeBonus.shotsRemaining <= 0) {
      if (this.activeBonus.totalBonusWin > 0) {
        this.gamblePot = this.activeBonus.totalBonusWin;
        this.gambleStepsUsed = 0;
      }
      this.activeBonus = null;
    }

    return response;
  }

  public async gambleDoubleOrNothing(pick: GamblePick): Promise<GambleResponse> {
    if (this.gamblePot <= 0 || this.gambleStepsUsed >= MAX_GAMBLE_STEPS) {
      throw new Error('No active win available to gamble.');
    }

    await this.delay(140);

    const won = Math.random() < GAMBLE_WIN_PROBABILITY;
    const opposite: GamblePick = pick === 'GOLD' ? 'EMERALD' : 'GOLD';
    const result: GamblePick = won ? pick : opposite;

    if (won) {
      this.balance = roundCurrency(this.balance + this.gamblePot);
      this.gamblePot = roundCurrency(this.gamblePot * 2);
      this.gambleStepsUsed += 1;
    } else {
      this.balance = roundCurrency(Math.max(0, this.balance - this.gamblePot));
      this.gamblePot = 0;
      this.gambleStepsUsed = MAX_GAMBLE_STEPS;
    }

    return {
      pick,
      result,
      won,
      currentWin: this.gamblePot,
      balance: this.balance,
      canDoubleAgain: won && this.gambleStepsUsed < MAX_GAMBLE_STEPS,
    };
  }

  private buildStrikerFeature(baseMatrix: SymbolId[][]): StrikerFeature {
    const finalMatrix = baseMatrix.map((col) => [...col]);
    const candidates: GridPosition[] = [];

    for (let col = 0; col < REEL_COUNT; col++) {
      for (let row = 0; row < ROW_COUNT; row++) {
        if (finalMatrix[col]?.[row] !== 'BALL') {
          candidates.push([col, row]);
        }
      }
    }

    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = candidates[i];
      const swap = candidates[j];
      if (tmp && swap) {
        candidates[i] = swap;
        candidates[j] = tmp;
      }
    }

    const picked = candidates.slice(0, 4);
    const highTargets: readonly SymbolId[] = ['TROPHY', 'TROPHY', 'BOOTS', 'GLOVES'];
    const kicks: StrikerKick[] = [];
    let totalMultiplier = 0;

    picked.forEach((position, idx) => {
      const [col, row] = position;
      const newSymbol = highTargets[idx] ?? 'TROPHY';
      const multiplier = idx < 2 ? 0 : Math.random() < 0.72 ? 1 : 2;

      const column = finalMatrix[col];
      if (column) {
        column[row] = newSymbol;
      }

      totalMultiplier += multiplier;
      kicks.push({ position, newSymbol, multiplier });
    });

    const normalizedTotal = Math.max(2, totalMultiplier);
    if (kicks[2] && kicks[3] && kicks[2].multiplier + kicks[3].multiplier < 2) {
      kicks[3].multiplier = 2 - kicks[2].multiplier;
    }

    return {
      kicks,
      finalMatrix,
      totalMultiplier: normalizedTotal,
    };
  }

  private generateMatrix(): SymbolId[][] {
    const matrix: SymbolId[][] = [];
    for (let col = 0; col < REEL_COUNT; col++) {
      const column: SymbolId[] = [];
      for (let row = 0; row < ROW_COUNT; row++) {
        column.push(this.pickWeightedSymbol());
      }
      matrix.push(column);
    }
    return matrix;
  }

  private pickWeightedSymbol(): SymbolId {
    let roll = Math.random() * TOTAL_WEIGHT;
    for (const entry of SYMBOL_WEIGHTS) {
      roll -= entry.weight;
      if (roll <= 0) {
        return entry.id;
      }
    }
    return 'SHIELD';
  }

  private evaluateMatrix(
    matrix: SymbolId[][],
    bet: number,
  ): {
    winLines: WinLine[];
    totalWin: number;
    winningPositions: GridPosition[];
    bonusTriggered: boolean;
  } {
    const winLines: WinLine[] = [];
    const positionSet = new Map<string, GridPosition>();

    PAYLINES.forEach((lineRows, index) => {
      const lineWin = this.evaluatePayline(matrix, lineRows, index + 1, bet);
      if (lineWin) {
        winLines.push(lineWin);
        for (const pos of lineWin.positions) {
          positionSet.set(`${pos[0]}:${pos[1]}`, pos);
        }
      }
    });

    const ballPositions: GridPosition[] = [];
    for (let col = 0; col < REEL_COUNT; col++) {
      const column = matrix[col];
      if (!column) continue;
      for (let row = 0; row < ROW_COUNT; row++) {
        if (column[row] === 'BALL') {
          ballPositions.push([col, row]);
        }
      }
    }

    const bonusTriggered = ballPositions.length >= 3;
    if (bonusTriggered) {
      const clampedCount = Math.min(ballPositions.length, 5) as 3 | 4 | 5;
      const payout = roundCurrency(bet * PAYTABLE.BALL[clampedCount]);
      winLines.push({
        lineId: 0,
        symbol: 'BALL',
        count: ballPositions.length,
        payout,
        positions: ballPositions,
      });
      for (const pos of ballPositions) {
        positionSet.set(`${pos[0]}:${pos[1]}`, pos);
      }
    }

    const totalWin = roundCurrency(winLines.reduce((acc, line) => acc + line.payout, 0));

    return {
      winLines,
      totalWin,
      winningPositions: Array.from(positionSet.values()),
      bonusTriggered,
    };
  }

  private evaluatePayline(
    matrix: SymbolId[][],
    rows: readonly [number, number, number, number, number],
    lineId: number,
    bet: number,
  ): WinLine | null {
    const lineSymbols: SymbolId[] = [];
    for (let col = 0; col < REEL_COUNT; col++) {
      const row = rows[col];
      const sym = row !== undefined ? matrix[col]?.[row] : undefined;
      if (!sym) return null;
      lineSymbols.push(sym);
    }

    const first = lineSymbols[0];
    if (!first || first === 'BALL') {
      return null;
    }

    let wildCount = 0;
    while (wildCount < REEL_COUNT && lineSymbols[wildCount] === 'TROPHY') {
      wildCount += 1;
    }

    const wildPayout =
      wildCount >= 3 ? roundCurrency(bet * PAYTABLE.TROPHY[wildCount as 3 | 4 | 5]) : 0;

    let targetSymbol: SymbolId | null = null;
    for (const sym of lineSymbols) {
      if (sym === 'BALL') break;
      if (sym !== 'TROPHY') {
        targetSymbol = sym;
        break;
      }
    }

    let regularCount = 0;
    let regularPayout = 0;
    if (targetSymbol) {
      for (const sym of lineSymbols) {
        if (sym === targetSymbol || sym === 'TROPHY') {
          regularCount += 1;
        } else {
          break;
        }
      }
      if (regularCount >= 3) {
        regularPayout = roundCurrency(bet * PAYTABLE[targetSymbol][regularCount as 3 | 4 | 5]);
      }
    }

    if (wildPayout === 0 && regularPayout === 0) {
      return null;
    }

    const useWildWin = wildPayout >= regularPayout;
    const winningSymbol: SymbolId = useWildWin ? 'TROPHY' : (targetSymbol as SymbolId);
    const winningCount = useWildWin ? wildCount : regularCount;
    const payout = useWildWin ? wildPayout : regularPayout;

    const positions: GridPosition[] = [];
    for (let col = 0; col < winningCount; col++) {
      const row = rows[col];
      if (row !== undefined) {
        positions.push([col, row]);
      }
    }

    return {
      lineId,
      symbol: winningSymbol,
      count: winningCount,
      payout,
      positions,
    };
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
      globalThis.setTimeout(resolve, ms);
    });
  }
}
