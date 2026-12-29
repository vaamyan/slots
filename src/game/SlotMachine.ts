import { Container, FillGradient, Graphics, Sprite, Text, Ticker } from 'pixi.js';
import gsap from 'gsap';
import { StateMachine } from '../core/StateMachine';
import {
  BUY_PENALTY_COST_MULT,
  BUY_STRIKER_COST_MULT,
  MockRgs,
} from '../services/MockRgs';
import {
  REEL_COUNT,
  ROW_COUNT,
  SpinResponse,
  StrikerFeature,
  SymbolId,
  WinLine,
} from '../types/rgs';
import { GameAssets } from './assets';
import { GambleOverlay } from './GambleOverlay';
import { PenaltyBonus } from './PenaltyBonus';
import { Reel } from './Reel';
import { SoundEngine } from './SoundEngine';
import { StrikerRig } from './StrikerRig';
import { SYMBOL_HEIGHT, SYMBOL_WIDTH } from './SymbolView';

export const VIRTUAL_WIDTH = 1280;
export const VIRTUAL_HEIGHT = 720;

const REEL_GAP = 4;
const GRID_WIDTH = REEL_COUNT * SYMBOL_WIDTH + (REEL_COUNT - 1) * REEL_GAP;
const GRID_HEIGHT = ROW_COUNT * SYMBOL_HEIGHT;
const GRID_ORIGIN_X = 202;
const GRID_ORIGIN_Y = 92;
const GRID_CENTER_X = GRID_ORIGIN_X + GRID_WIDTH / 2;

const STRIKER_HOME_X = 1170;
const STRIKER_HOME_Y = 418;

interface AmbientSpark {
  graphic: Graphics;
  speedY: number;
  driftX: number;
  phase: number;
}

interface CrowdFlash {
  graphic: Graphics;
  timer: number;
  interval: number;
}

interface JackpotMeter {
  label: Text;
  value: number;
  ratePerSec: number;
}

export interface SlotMachineCallbacks {
  onRoundSettled: (response: SpinResponse) => void;
  onBalanceSynced: (balance: number, winAmount: number, gambleAvailable: boolean) => void;
  onSpinStarted: (cost: number) => void;
  onSideBuyStriker: () => void;
  onSideBuyPenalty: () => void;
  onSideOpenGamble: () => void;
  onError: (message: string) => void;
}

export class SlotMachine extends Container {
  private readonly fsm: StateMachine;
  private readonly rgs: MockRgs;
  private readonly assets: GameAssets;
  private readonly sound: SoundEngine;
  private readonly callbacks: SlotMachineCallbacks;

  private readonly worldContainer: Container;
  private readonly pyroLayer: Container;
  private readonly lightningLayer: Graphics;
  private readonly reels: Reel[] = [];
  private readonly teaseFrame: Graphics;
  private readonly paylineOverlay: Graphics;
  private readonly fxLayer: Container;
  private readonly strikerRig: StrikerRig;
  private readonly strikerAura: Graphics;
  private readonly topWinPill: Container;
  private readonly topWinText: Text;
  private readonly buyStrikerPriceText: Text;
  private readonly buyPenaltyPriceText: Text;
  private readonly sideGambleBox: Container;
  private readonly sideGambleGlow: Graphics;
  private readonly sideGambleAmount: Text;
  private readonly sideGambleCta: Text;
  private readonly buyStrikerCard: Container;
  private readonly buyPenaltyCard: Container;
  private readonly winBannerContainer: Container;
  private readonly winSunburst: Graphics;
  private readonly winTierText: Text;
  private readonly winAmountText: Text;
  private readonly penaltyBonus: PenaltyBonus;
  private readonly gambleOverlay: GambleOverlay;

  private readonly ambientSparks: AmbientSpark[] = [];
  private readonly crowdFlashes: CrowdFlash[] = [];
  private readonly floodlights: Graphics[] = [];
  private readonly ledBulbs: Graphics[] = [];
  private readonly jackpots: JackpotMeter[] = [];

  private ambientTime = 0;
  private pyroCooldown = 1.6;
  private lightningCooldown = 2.2;
  private gamblePulseTween: gsap.core.Tween | null = null;
  private turboMode = false;

  constructor(
    fsm: StateMachine,
    rgs: MockRgs,
    assets: GameAssets,
    sound: SoundEngine,
    initialMatrix: readonly (readonly SymbolId[])[],
    initialBet: number,
    callbacks: SlotMachineCallbacks,
  ) {
    super();
    this.fsm = fsm;
    this.rgs = rgs;
    this.assets = assets;
    this.sound = sound;
    this.callbacks = callbacks;

    this.worldContainer = new Container();
    this.worldContainer.pivot.set(VIRTUAL_WIDTH / 2, VIRTUAL_HEIGHT / 2);
    this.worldContainer.position.set(VIRTUAL_WIDTH / 2, VIRTUAL_HEIGHT / 2);
    this.addChild(this.worldContainer);

    this.pyroLayer = new Container();
    this.buildVividFootballStadiumArena(assets);
    this.worldContainer.addChild(this.pyroLayer);

    this.createCrowdFlashes();
    this.createAmbientParticles();

    this.drawTopJackpotMarquee();
    this.drawGatesGoldFrame();

    for (let col = 0; col < REEL_COUNT; col++) {
      const initialColumn = initialMatrix[col] ?? ['TROPHY', 'BOOTS', 'JERSEY'];
      const reel = new Reel(initialColumn, assets.symbols);
      reel.position.set(GRID_ORIGIN_X + col * (SYMBOL_WIDTH + REEL_GAP), GRID_ORIGIN_Y);
      this.reels.push(reel);
      this.worldContainer.addChild(reel);
    }

    this.lightningLayer = new Graphics();
    this.worldContainer.addChild(this.lightningLayer);

    this.teaseFrame = new Graphics();
    this.teaseFrame
      .roundRect(-4, -4, SYMBOL_WIDTH + 8, GRID_HEIGHT + 8, 12)
      .stroke({ width: 9, color: 0x22d3ee, alpha: 0.52 })
      .stroke({ width: 4, color: 0x67e8f9 })
      .stroke({ width: 2, color: 0xffffff });
    this.teaseFrame.visible = false;
    this.worldContainer.addChild(this.teaseFrame);

    this.paylineOverlay = new Graphics();
    this.worldContainer.addChild(this.paylineOverlay);

    const leftPanels = this.drawLeftFeaturePanels(initialBet);
    this.buyStrikerCard = leftPanels.buyStrikerCard;
    this.buyPenaltyCard = leftPanels.buyPenaltyCard;
    this.buyStrikerPriceText = leftPanels.buyStrikerPriceText;
    this.buyPenaltyPriceText = leftPanels.buyPenaltyPriceText;
    this.sideGambleBox = leftPanels.gambleCard;
    this.sideGambleGlow = leftPanels.gambleGlow;
    this.sideGambleAmount = leftPanels.gambleAmountText;
    this.sideGambleCta = leftPanels.gambleCtaText;

    this.drawRightCrestLogo();

    this.strikerAura = new Graphics();
    this.strikerAura.circle(0, 12, 124).fill({ color: 0xfef08a, alpha: 0.28 });
    this.strikerAura.circle(0, 12, 78).fill({ color: 0x67e8f9, alpha: 0.18 });
    this.strikerAura.position.set(STRIKER_HOME_X, STRIKER_HOME_Y);

    this.strikerRig = new StrikerRig(assets.striker);
    this.strikerRig.position.set(STRIKER_HOME_X, STRIKER_HOME_Y);
    this.worldContainer.addChild(this.strikerAura, this.strikerRig);

    const goldGrad = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: 0xffffff },
        { offset: 0.3, color: 0xfef08a },
        { offset: 0.7, color: 0xd97706 },
        { offset: 1, color: 0x78350f },
      ],
    });

    this.topWinPill = new Container();
    this.topWinPill.position.set(GRID_CENTER_X, 92);
    this.topWinPill.alpha = 0;

    const pillBg = new Graphics();
    pillBg
      .roundRect(-190, -19, 380, 38, 19)
      .fill({ color: 0x3b0737, alpha: 0.96 })
      .stroke({ width: 3, fill: goldGrad });

    this.topWinText = new Text({
      text: '',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 18,
        fontWeight: '900',
        fill: '#fef08a',
        letterSpacing: 2,
      },
    });
    this.topWinText.anchor.set(0.5);
    this.topWinPill.addChild(pillBg, this.topWinText);
    this.worldContainer.addChild(this.topWinPill);

    this.fxLayer = new Container();
    this.worldContainer.addChild(this.fxLayer);

    this.winBannerContainer = new Container();
    this.winBannerContainer.position.set(GRID_CENTER_X, GRID_ORIGIN_Y + GRID_HEIGHT / 2);
    this.winBannerContainer.alpha = 0;
    this.winBannerContainer.scale.set(0.6);

    this.winSunburst = new Graphics();
    for (let i = 0; i < 20; i++) {
      const a0 = (Math.PI * 2 * i) / 20;
      const a1 = a0 + 0.14;
      this.winSunburst
        .poly([0, 0, Math.cos(a0) * 400, Math.sin(a0) * 400, Math.cos(a1) * 400, Math.sin(a1) * 400])
        .fill({ color: 0xfef08a, alpha: 0.26 });
    }
    this.winSunburst.visible = false;

    const bannerBg = new Graphics();
    bannerBg
      .roundRect(-285, -74, 570, 148, 26)
      .fill({ color: 0x350734, alpha: 0.97 })
      .stroke({ width: 5, fill: goldGrad });

    this.winTierText = new Text({
      text: 'BIG WIN!',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 28,
        fontWeight: '900',
        fill: '#67e8f9',
        letterSpacing: 4,
      },
    });
    this.winTierText.anchor.set(0.5);
    this.winTierText.position.set(0, -35);

    this.winAmountText = new Text({
      text: '$0.00',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 54,
        fontWeight: '900',
        fill: '#fef08a',
        stroke: { color: '#451a03', width: 6 },
        dropShadow: {
          alpha: 0.95,
          angle: Math.PI / 2,
          blur: 10,
          color: '#000000',
          distance: 4,
        },
      },
    });
    this.winAmountText.anchor.set(0.5);
    this.winAmountText.position.set(0, 22);

    this.winBannerContainer.addChild(
      this.winSunburst,
      bannerBg,
      this.winTierText,
      this.winAmountText,
    );
    this.worldContainer.addChild(this.winBannerContainer);

    this.penaltyBonus = new PenaltyBonus(rgs, assets, sound);
    this.gambleOverlay = new GambleOverlay(rgs, sound);
    this.addChild(this.penaltyBonus, this.gambleOverlay);

    Ticker.shared.add(this.updateAmbientAnimation, this);
  }

  public setTurbo(enabled: boolean): void {
    this.turboMode = enabled;
  }

  public updateBetPrices(bet: number): void {
    this.buyStrikerPriceText.text = `$${(bet * BUY_STRIKER_COST_MULT).toFixed(2)}`;
    this.buyPenaltyPriceText.text = `$${(bet * BUY_PENALTY_COST_MULT).toFixed(2)}`;
  }

  public syncSidePanelState(isIdle: boolean, gamblePot: number): void {
    this.buyStrikerCard.alpha = isIdle ? 1 : 0.55;
    this.buyStrikerCard.eventMode = isIdle ? 'static' : 'none';
    this.buyPenaltyCard.alpha = isIdle ? 1 : 0.55;
    this.buyPenaltyCard.eventMode = isIdle ? 'static' : 'none';

    const canGamble = isIdle && gamblePot > 0;
    this.sideGambleBox.eventMode = canGamble ? 'static' : 'none';
    this.sideGambleBox.cursor = canGamble ? 'pointer' : 'default';
    this.sideGambleAmount.text = `$${gamblePot.toFixed(2)}`;
    this.sideGambleCta.text = canGamble ? '2X GAMBLE!' : 'WIN POT';
    this.sideGambleCta.style.fill = canGamble ? '#67e8f9' : '#fef08a';

    this.gamblePulseTween?.kill();
    this.gamblePulseTween = null;
    if (canGamble) {
      this.sideGambleGlow.alpha = 0.35;
      this.gamblePulseTween = gsap.to(this.sideGambleGlow, {
        alpha: 0.95,
        duration: 0.45,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      });
    } else {
      this.sideGambleGlow.alpha = 0;
    }
  }

  public async spin(bet: number, buyStriker = false): Promise<void> {
    if (!this.fsm.is('IDLE')) {
      return;
    }

    this.sound.unlock();
    this.sound.playSpinStart();
    this.clearWinPresentation();
    this.fsm.transition('SPINNING');

    if (buyStriker) {
      this.showTopPill('4-KICK VOLLEY ACTIVATED!');
    }

    const spinCost = buyStriker ? bet * BUY_STRIKER_COST_MULT : bet;
    this.callbacks.onSpinStarted(spinCost);

    const turbo = this.turboMode;
    this.sound.startReelSpinLoop(turbo);
    this.reels.forEach((reel, col) => {
      reel.startSpin(col * (turbo ? 0.015 : 0.032), turbo);
    });

    let response: SpinResponse;
    try {
      const [rgsResult] = await Promise.all([
        this.rgs.spin(bet, buyStriker),
        this.waitGsap(turbo ? 0.2 : 0.44),
      ]);
      response = rgsResult;
    } catch (error) {
      this.sound.stopReelSpinLoop();
      await Promise.all(
        this.reels.map((reel, col) => {
          const currentColumn: SymbolId[] = [];
          for (let row = 0; row < ROW_COUNT; row++) {
            currentColumn.push(reel.getVisibleSymbolView(row)?.getSymbolId() ?? 'SHIELD');
          }
          return reel.stop(currentColumn, col * 0.05, true);
        }),
      );
      this.fsm.transition('IDLE');
      const message = error instanceof Error ? error.message : 'RGS connection error.';
      this.callbacks.onError(message);
      return;
    }

    this.fsm.transition('STOPPING');

    const baseCascade = turbo ? 0.065 : 0.135;
    let ballsSeen = 0;
    let wildsSeen = 0;
    let cumulativeDelay = 0;
    let remainingSpinningReels = REEL_COUNT;

    const stopPromises = this.reels.map((reel, col) => {
      const targetColumn = response.matrix[col] ?? ['SHIELD', 'MEDAL', 'JERSEY'];
      const isTeaseColumn = !turbo && ballsSeen >= 2;

      if (isTeaseColumn) {
        const teaseStartDelay = cumulativeDelay;
        cumulativeDelay += 0.56;
        gsap.delayedCall(teaseStartDelay, () => {
          this.showTeaseOnColumn(col);
          this.sound.playBonusTease();
          gsap.to(this.worldContainer.scale, { x: 1.03, y: 1.03, duration: 0.24, ease: 'power2.out' });
        });
      } else if (col > 0) {
        cumulativeDelay += baseCascade;
      }

      const colDelay = cumulativeDelay;
      const colBalls = targetColumn.filter((s) => s === 'BALL').length;
      const colWilds = targetColumn.filter((s) => s === 'TROPHY').length;
      ballsSeen += colBalls;
      wildsSeen += colWilds;

      return reel.stop(targetColumn, colDelay, turbo, () => {
        remainingSpinningReels = Math.max(0, remainingSpinningReels - 1);
        this.sound.setActiveSpinningReels(remainingSpinningReels);
        this.sound.playReelStop(col);
        if (isTeaseColumn) {
          this.teaseFrame.visible = false;
        }
        if (colBalls > 0) {
          this.sound.playSpecialLand(true, ballsSeen);
          this.playScreenShake(6);
        } else if (colWilds > 0) {
          this.sound.playSpecialLand(false, wildsSeen);
        }
      });
    });

    await Promise.all(stopPromises);
    this.sound.stopReelSpinLoop();
    this.teaseFrame.visible = false;
    gsap.to(this.worldContainer.scale, { x: 1, y: 1, duration: 0.2, ease: 'power2.out' });

    if (response.strikerFeature) {
      this.fsm.transition('STRIKER_FEATURE');
      await this.playStrikerFeature(response.strikerFeature);
    }

    this.fsm.transition('EVALUATING');
    this.callbacks.onRoundSettled(response);

    if (response.winningPositions.length > 0) {
      this.showTopPill(
        response.strikerFeature
          ? `WIN $${response.totalWin.toFixed(2)} (x${response.strikerFeature.totalMultiplier})`
          : `WIN $${response.totalWin.toFixed(2)}`,
      );
      await this.presentWins(response, bet);
    } else {
      gsap.to(this.topWinPill, { alpha: 0, duration: 0.18 });
      await this.waitGsap(turbo ? 0.06 : 0.14);
    }

    if (response.bonusTriggered) {
      this.fsm.transition('BONUS');
      await this.launchPenaltyBonus(bet, false);
    }

    this.fsm.transition('IDLE');
  }

  public async buyPenaltyBonus(bet: number): Promise<void> {
    if (!this.fsm.is('IDLE')) {
      return;
    }

    this.sound.unlock();
    this.clearWinPresentation();
    this.fsm.transition('BONUS');
    try {
      await this.launchPenaltyBonus(bet, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to start Penalty Bonus.';
      this.callbacks.onError(message);
    }
    this.fsm.transition('IDLE');
  }

  public async openGamble(): Promise<void> {
    if (!this.fsm.is('IDLE') || this.rgs.getGamblePot() <= 0) {
      return;
    }

    this.sound.unlock();
    this.fsm.transition('GAMBLE');
    await this.gambleOverlay.open((balance, currentWin) => {
      this.callbacks.onBalanceSynced(balance, currentWin, currentWin > 0);
    });
    this.callbacks.onBalanceSynced(this.rgs.getBalance(), 0, false);
    this.fsm.transition('IDLE');
  }

  private showTopPill(text: string): void {
    this.topWinText.text = text;
    gsap.killTweensOf(this.topWinPill);
    gsap.to(this.topWinPill, { alpha: 1, duration: 0.18 });
  }

  private showTeaseOnColumn(col: number): void {
    this.teaseFrame.position.set(GRID_ORIGIN_X + col * (SYMBOL_WIDTH + REEL_GAP), GRID_ORIGIN_Y);
    this.teaseFrame.visible = true;
    this.teaseFrame.alpha = 1;
    gsap.killTweensOf(this.teaseFrame);
    gsap.to(this.teaseFrame, {
      alpha: 0.25,
      duration: 0.09,
      repeat: -1,
      yoyo: true,
    });
  }

  private async launchPenaltyBonus(bet: number, chargeBuyCost: boolean): Promise<void> {
    await this.penaltyBonus.play(bet, chargeBuyCost, (balance, bonusWin) => {
      this.callbacks.onBalanceSynced(balance, bonusWin, this.rgs.getGamblePot() > 0);
    });
  }

  private async playStrikerFeature(feature: StrikerFeature): Promise<void> {
    this.showTopPill('4-KICK POWER VOLLEY!');
    this.flashLightningArc();
    this.spawnPyroBurst(160, 120);
    this.spawnPyroBurst(VIRTUAL_WIDTH - 160, 120);

    let runningMult = 0;

    for (let idx = 0; idx < feature.kicks.length; idx++) {
      const kick = feature.kicks[idx]!;
      const [col, row] = kick.position;
      const target = this.getCellCenter(col, row);

      const offset = this.strikerRig.getBootWorldOffset();
      const bootPoint = {
        x: STRIKER_HOME_X + offset.x,
        y: STRIKER_HOME_Y + offset.y,
      };

      const ball = this.createFlightBall();
      ball.position.set(bootPoint.x, bootPoint.y - 110);
      ball.alpha = 0;
      this.fxLayer.addChild(ball);

      gsap.to(ball, {
        alpha: 1,
        y: bootPoint.y,
        rotation: 4,
        duration: 0.2,
        ease: 'power2.in',
      });

      let ballFlightPromise: Promise<void> | null = null;

      await this.strikerRig.playArticulatedKick(() => {
        this.sound.playKickImpact(idx);
        this.flashLightningArc();
        this.spawnBootContactFlash(bootPoint.x, bootPoint.y);
        this.playScreenShake(8);
        ballFlightPromise = this.flyPowerBall(ball, bootPoint.x, bootPoint.y, target.x, target.y);
      });

      if (ballFlightPromise) {
        await ballFlightPromise;
      }

      this.sound.playTileStrikeExplosion(idx, kick.multiplier > 0);
      const view = this.reels[col]?.getVisibleSymbolView(row);
      if (view) {
        view.playStrikeTransform(kick.newSymbol, kick.multiplier);
      }

      if (kick.multiplier > 0) {
        runningMult += kick.multiplier;
        this.showTopPill(`MULTIPLIER x${Math.max(2, runningMult)}!`);
      }

      this.spawnImpactShockwave(target.x, target.y);
      this.playScreenShake(10);
      await this.waitGsap(this.turboMode ? 0.04 : 0.09);
    }

    this.showTopPill(`TOTAL MULTIPLIER x${feature.totalMultiplier}!`);
    await this.waitGsap(this.turboMode ? 0.14 : 0.24);
  }

  private createFlightBall(): Container {
    const ball = new Container();
    const radius = 22;

    const glow = new Graphics();
    glow.circle(0, 0, radius + 14).fill({ color: 0x67e8f9, alpha: 0.45 });
    glow.circle(0, 0, radius + 8).fill({ color: 0xfef08a, alpha: 0.72 });

    const sprite = new Sprite(this.assets.symbols.BALL);
    sprite.anchor.set(0.5);
    const scale =
      (radius * 2.15) /
      Math.min(this.assets.symbols.BALL.width, this.assets.symbols.BALL.height);
    sprite.scale.set(scale);

    ball.addChild(glow, sprite);
    return ball;
  }

  private flyPowerBall(
    ball: Container,
    startX: number,
    startY: number,
    endX: number,
    endY: number,
  ): Promise<void> {
    return new Promise((resolve) => {
      const progress = { p: 0 };
      const liftHeight = 75 + Math.random() * 55;

      gsap.to(progress, {
        p: 1,
        duration: 0.25,
        ease: 'power2.in',
        onUpdate: () => {
          const p = progress.p;
          const lift = Math.sin(p * Math.PI) * liftHeight;
          ball.x = startX + (endX - startX) * p;
          ball.y = startY + (endY - startY) * p - lift;
          ball.rotation = p * 18;
          ball.scale.set(1.15 - p * 0.22);

          const ember = new Graphics();
          ember
            .circle(0, 0, 6 + Math.random() * 5)
            .fill({ color: Math.random() > 0.4 ? 0xfef08a : 0x67e8f9, alpha: 0.92 });
          ember.position.set(ball.x, ball.y);
          this.fxLayer.addChild(ember);

          gsap.to(ember, {
            alpha: 0,
            scale: 0.1,
            duration: 0.22,
            onComplete: () => {
              ember.removeFromParent();
              ember.destroy();
            },
          });
        },
        onComplete: () => {
          ball.removeFromParent();
          ball.destroy({ children: true });
          resolve();
        },
      });
    });
  }

  private spawnBootContactFlash(x: number, y: number): void {
    const burst = new Graphics();
    burst.circle(0, 0, 34).fill({ color: 0xffffff, alpha: 0.96 });
    burst.circle(0, 0, 56).stroke({ width: 5, color: 0x67e8f9, alpha: 0.95 });
    burst.position.set(x, y);
    this.fxLayer.addChild(burst);

    gsap.to(burst.scale, { x: 2.2, y: 2.2, duration: 0.22, ease: 'power2.out' });
    gsap.to(burst, {
      alpha: 0,
      duration: 0.22,
      onComplete: () => {
        burst.removeFromParent();
        burst.destroy();
      },
    });
  }

  private spawnImpactShockwave(x: number, y: number): void {
    const ring = new Graphics();
    ring.circle(0, 0, 24).stroke({ width: 6, color: 0x67e8f9 });
    ring.circle(0, 0, 14).stroke({ width: 4, color: 0xfef08a });
    ring.position.set(x, y);
    this.fxLayer.addChild(ring);

    gsap.to(ring.scale, { x: 3.4, y: 3.4, duration: 0.36, ease: 'power2.out' });
    gsap.to(ring, {
      alpha: 0,
      duration: 0.36,
      ease: 'power2.out',
      onComplete: () => {
        ring.removeFromParent();
        ring.destroy();
      },
    });

    for (let i = 0; i < 16; i++) {
      const spark = new Graphics();
      spark
        .circle(0, 0, 3.8 + Math.random() * 3)
        .fill({ color: i % 2 === 0 ? 0xfef08a : 0x67e8f9 });
      spark.position.set(x, y);
      this.fxLayer.addChild(spark);

      const angle = (Math.PI * 2 * i) / 16 + Math.random() * 0.3;
      const dist = 52 + Math.random() * 72;
      gsap.to(spark, {
        x: x + Math.cos(angle) * dist,
        y: y + Math.sin(angle) * dist,
        alpha: 0,
        duration: 0.42,
        ease: 'power2.out',
        onComplete: () => {
          spark.removeFromParent();
          spark.destroy();
        },
      });
    }
  }

  private async presentWins(response: SpinResponse, bet: number): Promise<void> {
    const winningRowsByCol = new Map<number, Set<number>>();
    for (const [col, row] of response.winningPositions) {
      const set = winningRowsByCol.get(col) ?? new Set<number>();
      set.add(row);
      winningRowsByCol.set(col, set);
    }

    this.reels.forEach((reel, col) => {
      reel.setNonWinningDimmed(winningRowsByCol.get(col) ?? new Set<number>());
    });

    this.drawWinningPaylines(response.winLines);

    const winRatio = bet > 0 ? response.totalWin / bet : 0;
    const isBigWin = winRatio >= 3;
    const isMegaWin = winRatio >= 8;
    const isSuperWin = winRatio >= 15;

    this.sound.playWinFanfare(isBigWin || response.bonusTriggered);
    this.spawnGoldCoins(isSuperWin ? 120 : isBigWin ? 75 : 36);
    this.spawnPyroBurst(140, 120);
    this.spawnPyroBurst(VIRTUAL_WIDTH - 140, 120);

    const symbolPulsePromises: Promise<void>[] = [];
    for (const [col, row] of response.winningPositions) {
      const view = this.reels[col]?.getVisibleSymbolView(row);
      if (view) {
        symbolPulsePromises.push(view.playWinPulse(this.turboMode ? 0.75 : 1.15));
      }
    }

    if (isBigWin || response.bonusTriggered) {
      this.playScreenShake(11);
      this.flashLightningArc();

      const finalTier = response.bonusTriggered
        ? 'PENALTY BONUS TRIGGERED!'
        : isSuperWin
          ? 'SUPER JACKPOT WIN!'
          : isMegaWin
            ? 'MEGA WIN!'
            : 'BIG WIN!';

      this.winTierText.text = isBigWin ? 'BIG WIN!' : finalTier;
      this.winSunburst.visible = true;
      this.winAmountText.text = '$0.00';

      gsap.killTweensOf(this.winBannerContainer);
      gsap.killTweensOf(this.winBannerContainer.scale);
      this.winBannerContainer.alpha = 0;
      this.winBannerContainer.scale.set(0.58);

      const rollup = { val: 0 };
      let tickStep = 0;

      const bannerPromise = new Promise<void>((resolve) => {
        const tl = gsap.timeline({ onComplete: resolve });
        tl.to(this.winBannerContainer, { alpha: 1, duration: 0.18, ease: 'power2.out' }, 0)
          .to(
            this.winBannerContainer.scale,
            { x: 1, y: 1, duration: 0.3, ease: 'back.out(1.9)' },
            0,
          )
          .to(
            rollup,
            {
              val: response.totalWin,
              duration: 1.05,
              ease: 'power2.out',
              onUpdate: () => {
                this.winAmountText.text = `$${rollup.val.toFixed(2)}`;
                tickStep += 1;
                if (tickStep % 3 === 0) {
                  this.sound.playCoinTick(tickStep);
                }
              },
              onComplete: () => {
                this.winTierText.text = finalTier;
                this.winAmountText.text = `$${response.totalWin.toFixed(2)}`;
              },
            },
            0.05,
          )
          .to(this.winBannerContainer, { alpha: 0, duration: 0.25, ease: 'power1.in' }, '+=1.1');
      });

      await Promise.all([bannerPromise, ...symbolPulsePromises]);
    } else {
      await Promise.all(symbolPulsePromises);
    }
  }

  private spawnGoldCoins(count: number): void {
    const originX = GRID_CENTER_X;
    const originY = GRID_ORIGIN_Y + GRID_HEIGHT - 16;

    for (let i = 0; i < count; i++) {
      const coin = new Graphics();
      coin
        .circle(0, 0, 13)
        .fill({ color: 0xfacc15 })
        .stroke({ width: 3, color: 0xfffbeb });
      coin.circle(0, 0, 6).stroke({ width: 1.5, color: 0x92400e });
      coin.position.set(originX + (Math.random() - 0.5) * 480, originY);
      this.fxLayer.addChild(coin);

      const vx = (Math.random() - 0.5) * 680;
      const peakY = originY - (220 + Math.random() * 360);
      const delay = Math.random() * 0.38;

      const tl = gsap.timeline({
        delay,
        onComplete: () => {
          coin.removeFromParent();
          coin.destroy();
        },
      });

      tl.to(coin, { x: originX + vx, rotation: (Math.random() - 0.5) * 16, duration: 1.05, ease: 'none' }, 0)
        .to(coin, { y: peakY, duration: 0.44, ease: 'power2.out' }, 0)
        .to(coin, { y: VIRTUAL_HEIGHT + 40, duration: 0.61, ease: 'power2.in' }, 0.44)
        .to(coin.scale, { x: 0.14, duration: 0.12, repeat: 7, yoyo: true }, 0)
        .to(coin, { alpha: 0, duration: 0.2 }, 0.85);
    }
  }

  private spawnPyroBurst(originX: number, originY: number): void {
    const coreFlash = new Graphics();
    coreFlash.circle(0, 0, 20).fill({ color: 0xfffbeb, alpha: 0.9 });
    coreFlash.position.set(originX, originY);
    this.pyroLayer.addChild(coreFlash);
    gsap.to(coreFlash, {
      alpha: 0,
      scale: 2.2,
      duration: 0.35,
      onComplete: () => {
        coreFlash.removeFromParent();
        coreFlash.destroy();
      },
    });

    for (let i = 0; i < 18; i++) {
      const spark = new Graphics();
      const color = i % 3 === 0 ? 0x67e8f9 : i % 2 === 0 ? 0xfef08a : 0xf59e0b;
      spark.circle(0, 0, 2.5 + Math.random() * 2.5).fill({ color, alpha: 0.95 });
      spark.position.set(originX, originY);
      this.pyroLayer.addChild(spark);

      const angle = (Math.PI * 2 * i) / 18 + (Math.random() - 0.5) * 0.25;
      const dist = 48 + Math.random() * 105;
      gsap.to(spark, {
        x: originX + Math.cos(angle) * dist,
        y: originY + Math.sin(angle) * dist + 34,
        alpha: 0,
        duration: 0.8 + Math.random() * 0.4,
        ease: 'power2.out',
        onComplete: () => {
          spark.removeFromParent();
          spark.destroy();
        },
      });
    }
  }

  private flashLightningArc(): void {
    this.lightningLayer.clear();
    const startX = GRID_ORIGIN_X + 60 + Math.random() * (GRID_WIDTH - 120);
    let cx = startX;
    let cy = 60;

    this.lightningLayer.moveTo(cx, cy);
    for (let i = 0; i < 7; i++) {
      cx += (Math.random() - 0.5) * 85;
      cy += 64;
      this.lightningLayer.lineTo(cx, cy);
    }

    this.lightningLayer.stroke({ width: 7, color: 0x22d3ee, alpha: 0.65 });
    this.lightningLayer.stroke({ width: 2.5, color: 0xffffff, alpha: 0.98 });
    this.lightningLayer.alpha = 1;

    gsap.killTweensOf(this.lightningLayer);
    gsap.to(this.lightningLayer, {
      alpha: 0,
      duration: 0.24,
      ease: 'power2.out',
      onComplete: () => this.lightningLayer.clear(),
    });
  }

  private playScreenShake(intensity = 6): void {
    const tl = gsap.timeline();
    tl.to(this.worldContainer, {
      x: VIRTUAL_WIDTH / 2 - intensity,
      y: VIRTUAL_HEIGHT / 2 + intensity * 0.6,
      duration: 0.032,
    })
      .to(this.worldContainer, {
        x: VIRTUAL_WIDTH / 2 + intensity,
        y: VIRTUAL_HEIGHT / 2 - intensity * 0.6,
        duration: 0.032,
      })
      .to(this.worldContainer, {
        x: VIRTUAL_WIDTH / 2 - intensity * 0.5,
        y: VIRTUAL_HEIGHT / 2 + intensity * 0.3,
        duration: 0.032,
      })
      .to(this.worldContainer, { x: VIRTUAL_WIDTH / 2, y: VIRTUAL_HEIGHT / 2, duration: 0.04 });
  }

  private drawWinningPaylines(winLines: readonly WinLine[]): void {
    this.paylineOverlay.clear();

    winLines.forEach((line) => {
      if (line.lineId === 0 || line.positions.length < 2) {
        return;
      }

      const first = line.positions[0];
      if (!first) return;

      const startPoint = this.getCellCenter(first[0], first[1]);
      this.paylineOverlay.moveTo(startPoint.x, startPoint.y);

      for (let i = 1; i < line.positions.length; i++) {
        const pos = line.positions[i];
        if (!pos) continue;
        const pt = this.getCellCenter(pos[0], pos[1]);
        this.paylineOverlay.lineTo(pt.x, pt.y);
      }

      this.paylineOverlay.stroke({
        width: 8,
        color: 0x22d3ee,
        alpha: 0.45,
        cap: 'round',
        join: 'round',
      });
      this.paylineOverlay.stroke({
        width: 3,
        color: 0xffffff,
        alpha: 0.96,
        cap: 'round',
        join: 'round',
      });
    });
  }

  private getCellCenter(col: number, row: number): { x: number; y: number } {
    return {
      x: GRID_ORIGIN_X + col * (SYMBOL_WIDTH + REEL_GAP) + SYMBOL_WIDTH / 2,
      y: GRID_ORIGIN_Y + row * SYMBOL_HEIGHT + SYMBOL_HEIGHT / 2,
    };
  }

  private clearWinPresentation(): void {
    this.paylineOverlay.clear();
    this.teaseFrame.visible = false;
    gsap.killTweensOf(this.winBannerContainer);
    gsap.killTweensOf(this.winBannerContainer.scale);
    this.winBannerContainer.alpha = 0;
    this.topWinPill.alpha = 0;

    for (const reel of this.reels) {
      reel.resetAllSymbolVisuals();
    }
  }

  private waitGsap(durationSeconds: number): Promise<void> {
    return new Promise((resolve) => {
      gsap.delayedCall(durationSeconds, resolve);
    });
  }

  private createCrowdFlashes(): void {
    const layer = new Container();
    this.worldContainer.addChild(layer);

    for (let i = 0; i < 28; i++) {
      const side = i % 2 === 0 ? 0 : 1;
      const x = side === 0 ? 12 + Math.random() * 170 : VIRTUAL_WIDTH - 182 + Math.random() * 170;
      const y = 120 + Math.random() * 340;

      const flash = new Graphics();
      flash.circle(0, 0, 2.5).fill({ color: 0xffffff });
      flash.circle(0, 0, 8).fill({ color: 0xfef08a, alpha: 0.55 });
      flash.position.set(x, y);
      flash.alpha = 0;
      layer.addChild(flash);

      this.crowdFlashes.push({
        graphic: flash,
        timer: Math.random() * 2,
        interval: 0.7 + Math.random() * 2.2,
      });
    }
  }

  private createAmbientParticles(): void {
    const layer = new Container();
    this.worldContainer.addChild(layer);

    for (let i = 0; i < 46; i++) {
      const graphic = new Graphics();
      const radius = 1.8 + Math.random() * 2.8;
      graphic
        .circle(0, 0, radius)
        .fill({ color: i % 3 === 0 ? 0xffffff : 0xfef08a, alpha: 0.7 });
      graphic.position.set(Math.random() * VIRTUAL_WIDTH, Math.random() * VIRTUAL_HEIGHT);
      layer.addChild(graphic);

      this.ambientSparks.push({
        graphic,
        speedY: 20 + Math.random() * 30,
        driftX: 15 + Math.random() * 20,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private updateAmbientAnimation(ticker: Ticker): void {
    const dt = ticker.deltaMS / 1000;
    this.ambientTime += dt;

    if (this.winSunburst.visible) {
      this.winSunburst.rotation += dt * 1.1;
    }

    for (const jp of this.jackpots) {
      jp.value += jp.ratePerSec * dt;
      jp.label.text = `$${jp.value.toFixed(2)}`;
    }

    const boost = this.fsm.is('IDLE') ? 1 : 1.8;
    this.floodlights.forEach((beam, idx) => {
      const dir = idx % 2 === 0 ? 1 : -1;
      beam.rotation = dir * Math.sin(this.ambientTime * (0.48 + idx * 0.1) * boost + idx) * 0.2;
    });

    const ledSpeed = this.fsm.is('IDLE') ? 6 : 18;
    this.ledBulbs.forEach((bulb, idx) => {
      const wave = Math.sin(this.ambientTime * ledSpeed - idx * 0.5);
      bulb.alpha = 0.28 + (wave * 0.5 + 0.5) * 0.72;
    });

    for (const flash of this.crowdFlashes) {
      flash.timer -= dt;
      if (flash.timer <= 0) {
        flash.timer = flash.interval;
        flash.graphic.alpha = 1;
        gsap.to(flash.graphic, { alpha: 0, duration: 0.2, ease: 'power2.out' });
      }
    }

    this.pyroCooldown -= dt;
    if (this.pyroCooldown <= 0) {
      this.pyroCooldown = this.fsm.is('IDLE') ? 2.1 + Math.random() * 1.4 : 0.85;
      const isLeft = Math.random() > 0.5;
      const x = isLeft ? 65 + Math.random() * 120 : VIRTUAL_WIDTH - 185 + Math.random() * 120;
      const y = 70 + Math.random() * 110;
      this.spawnPyroBurst(x, y);
    }

    this.strikerAura.alpha = 0.7 + Math.sin(this.ambientTime * 2.8) * 0.22;

    this.lightningCooldown -= dt;
    if (this.lightningCooldown <= 0) {
      this.lightningCooldown = this.fsm.is('IDLE') ? 4.2 : 1.05;
      if (!this.fsm.is('IDLE')) {
        this.flashLightningArc();
      }
    }

    for (const spark of this.ambientSparks) {
      spark.graphic.y -= spark.speedY * dt;
      spark.graphic.x += Math.sin(this.ambientTime * 1.5 + spark.phase) * spark.driftX * dt;
      if (spark.graphic.y < -12) {
        spark.graphic.y = VIRTUAL_HEIGHT + 12;
        spark.graphic.x = Math.random() * VIRTUAL_WIDTH;
      }
    }
  }

  private drawTopJackpotMarquee(): void {
    const specs = [
      {
        title: 'MINI JACKPOT',
        start: 512.4,
        rate: 0.37,
        x: 342,
        w: 236,
        bgTop: 0x1e3a8a,
        bgBot: 0x0f172a,
        titleFill: '#7dd3fc',
      },
      {
        title: 'GRAND JACKPOT',
        start: 10482.75,
        rate: 2.87,
        x: GRID_CENTER_X,
        w: 300,
        bgTop: 0x581c87,
        bgBot: 0x260425,
        titleFill: '#fef08a',
      },
      {
        title: 'MAJOR JACKPOT',
        start: 908,
        rate: 0.93,
        x: 908,
        w: 236,
        bgTop: 0x991b1b,
        bgBot: 0x3b0707,
        titleFill: '#fca5a5',
      },
    ];

    const goldBorder = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 1, y: 1 },
      colorStops: [
        { offset: 0, color: 0xffffff },
        { offset: 0.25, color: 0xfef08a },
        { offset: 0.55, color: 0xd97706 },
        { offset: 0.85, color: 0xfde047 },
        { offset: 1, color: 0x78350f },
      ],
    });

    const majorSpec = specs[2];
    if (majorSpec) {
      majorSpec.start = 2541.9;
    }

    for (const spec of specs) {
      const isGrand = spec.title === 'GRAND JACKPOT';
      const h = isGrand ? 64 : 54;
      const y = isGrand ? 10 : 16;

      const fillGrad = new FillGradient({
        type: 'linear',
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        colorStops: [
          { offset: 0, color: spec.bgTop },
          { offset: 1, color: spec.bgBot },
        ],
      });

      const box = new Graphics();
      box
        .roundRect(spec.x - spec.w / 2, y, spec.w, h, 14)
        .fill(fillGrad)
        .stroke({ width: isGrand ? 4 : 3, fill: goldBorder });
      this.worldContainer.addChild(box);

      const titleText = new Text({
        text: spec.title,
        style: {
          fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
          fontSize: isGrand ? 12 : 10,
          fontWeight: '900',
          fill: spec.titleFill,
          letterSpacing: 2.5,
        },
      });
      titleText.anchor.set(0.5);
      titleText.position.set(spec.x, y + (isGrand ? 17 : 15));

      const valText = new Text({
        text: `$${spec.start.toFixed(2)}`,
        style: {
          fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
          fontSize: isGrand ? 28 : 22,
          fontWeight: '900',
          fill: '#ffffff',
          dropShadow: { alpha: 0.9, angle: Math.PI / 2, blur: 5, color: '#000000', distance: 2 },
        },
      });
      valText.anchor.set(0.5);
      valText.position.set(spec.x, y + (isGrand ? 44 : 38));

      this.worldContainer.addChild(titleText, valText);
      this.jackpots.push({ label: valText, value: spec.start, ratePerSec: spec.rate });
    }
  }

  private buildVividFootballStadiumArena(assets: GameAssets): void {
    const stadiumSprite = new Sprite(assets.stadiumBg);
    stadiumSprite.anchor.set(0.5, 0.42);
    stadiumSprite.position.set(VIRTUAL_WIDTH / 2, 310);
    const scale = Math.max(
      VIRTUAL_WIDTH / assets.stadiumBg.width,
      VIRTUAL_HEIGHT / assets.stadiumBg.height,
    );
    stadiumSprite.scale.set(scale);
    this.worldContainer.addChild(stadiumSprite);

    const warmAtmosphere = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: 'rgba(88, 28, 135, 0.36)' },
        { offset: 0.55, color: 'rgba(217, 119, 6, 0.16)' },
        { offset: 1, color: 'rgba(6, 78, 59, 0.12)' },
      ],
    });
    const tintOverlay = new Graphics();
    tintOverlay.rect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT).fill(warmAtmosphere);
    this.worldContainer.addChild(tintOverlay);

    const beamSpecs = [
      { x: 110, color: 0xfef08a, alpha: 0.18 },
      { x: 380, color: 0xfffbeb, alpha: 0.12 },
      { x: 900, color: 0xfffbeb, alpha: 0.12 },
      { x: 1170, color: 0xfef08a, alpha: 0.18 },
    ];

    for (const spec of beamSpecs) {
      const beam = new Graphics();
      beam.poly([0, 0, 190, 620, -150, 620]).fill({ color: spec.color, alpha: spec.alpha });
      beam.position.set(spec.x, -30);
      this.floodlights.push(beam);
      this.worldContainer.addChild(beam);
    }

    const pitchGrad = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: 0x15803d },
        { offset: 0.4, color: 0x16a34a },
        { offset: 0.8, color: 0x0f5132 },
        { offset: 1, color: 0x052e16 },
      ],
    });

    const pitch = new Graphics();
    pitch.rect(0, 520, VIRTUAL_WIDTH, 200).fill(pitchGrad);

    for (let i = 0; i < 10; i++) {
      if (i % 2 === 0) {
        const x0 = i * 128;
        const x1 = x0 + 128;
        const bx0 = (x0 - 640) * 1.45 + 640;
        const bx1 = (x1 - 640) * 1.45 + 640;
        pitch.poly([x0, 520, x1, 520, bx1, 720, bx0, 720]).fill({ color: 0x4ade80, alpha: 0.16 });
      }
    }

    pitch
      .moveTo(0, 568)
      .lineTo(VIRTUAL_WIDTH, 568)
      .stroke({ width: 3.5, color: 0xffffff, alpha: 0.72 });
    pitch
      .poly([250, 568, 1030, 568, 1180, 695, 100, 695])
      .stroke({ width: 3.5, color: 0xffffff, alpha: 0.62 });
    pitch
      .ellipse(VIRTUAL_WIDTH / 2, 650, 290, 62)
      .fill({ color: 0xfef08a, alpha: 0.24 });

    const bottomReadability = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: 'rgba(5, 25, 15, 0)' },
        { offset: 1, color: 'rgba(4, 15, 10, 0.78)' },
      ],
    });
    pitch.rect(0, 580, VIRTUAL_WIDTH, 140).fill(bottomReadability);

    this.worldContainer.addChild(pitch);
  }

  private drawGatesGoldFrame(): void {
    const fx = GRID_ORIGIN_X - 12;
    const fy = GRID_ORIGIN_Y - 10;
    const fw = GRID_WIDTH + 24;
    const fh = GRID_HEIGHT + 20;

    const goldGrad = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 1, y: 1 },
      colorStops: [
        { offset: 0, color: 0xffffff },
        { offset: 0.18, color: 0xfef08a },
        { offset: 0.48, color: 0xd97706 },
        { offset: 0.78, color: 0xfde047 },
        { offset: 1, color: 0x78350f },
      ],
    });

    const plumBg = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: 0x3b0739 },
        { offset: 0.5, color: 0x56104d },
        { offset: 1, color: 0x2a0427 },
      ],
    });

    const frame = new Graphics();

    frame
      .roundRect(fx - 4, fy + 6, fw + 8, fh + 10, 16)
      .fill({ color: 0x0a0410, alpha: 0.65 });

    frame
      .poly([fx - 26, fy - 14, fx + 38, fy - 8, fx + 14, fy + 30])
      .fill(goldGrad)
      .stroke({ width: 2, color: 0x451a03 });

    frame
      .poly([fx + fw + 26, fy - 14, fx + fw - 38, fy - 8, fx + fw - 14, fy + 30])
      .fill(goldGrad)
      .stroke({ width: 2, color: 0x451a03 });

    frame
      .poly([fx - 26, fy + fh + 14, fx + 38, fy + fh + 8, fx + 14, fy + fh - 30])
      .fill(goldGrad)
      .stroke({ width: 2, color: 0x451a03 });

    frame
      .poly([fx + fw + 26, fy + fh + 14, fx + fw - 38, fy + fh + 8, fx + fw - 14, fy + fh - 30])
      .fill(goldGrad)
      .stroke({ width: 2, color: 0x451a03 });

    frame
      .roundRect(fx, fy, fw, fh, 12)
      .fill(goldGrad)
      .stroke({ width: 2.5, color: 0x451a03 });

    frame
      .roundRect(GRID_ORIGIN_X - 2, GRID_ORIGIN_Y - 2, GRID_WIDTH + 4, GRID_HEIGHT + 4, 8)
      .fill(plumBg)
      .stroke({ width: 2, color: 0xfef08a, alpha: 0.8 });

    for (let col = 1; col < REEL_COUNT; col++) {
      const lx = GRID_ORIGIN_X + col * (SYMBOL_WIDTH + REEL_GAP) - REEL_GAP / 2;
      frame
        .moveTo(lx, GRID_ORIGIN_Y + 12)
        .lineTo(lx, GRID_ORIGIN_Y + GRID_HEIGHT - 12)
        .stroke({ width: 1.5, color: 0xfef08a, alpha: 0.16 });
    }

    this.worldContainer.addChild(frame);

    const bulbPoints: [number, number][] = [];
    for (let i = 1; i <= 11; i++) {
      bulbPoints.push([fx + (fw * i) / 12, fy + 4]);
    }
    for (let i = 1; i <= 7; i++) {
      bulbPoints.push([fx + fw - 4, fy + (fh * i) / 8]);
    }
    for (let i = 11; i >= 1; i--) {
      bulbPoints.push([fx + (fw * i) / 12, fy + fh - 4]);
    }
    for (let i = 7; i >= 1; i--) {
      bulbPoints.push([fx + 4, fy + (fh * i) / 8]);
    }

    bulbPoints.forEach(([bx, by], idx) => {
      const bulb = new Graphics();
      const glowColor = idx % 2 === 0 ? 0xfffbeb : 0xfacc15;
      bulb.circle(0, 0, 5).fill({ color: glowColor, alpha: 0.55 });
      bulb.circle(0, 0, 2.5).fill({ color: 0xffffff });
      bulb.position.set(bx, by);
      this.ledBulbs.push(bulb);
      this.worldContainer.addChild(bulb);
    });
  }

  private drawLeftFeaturePanels(initialBet: number): {
    buyStrikerCard: Container;
    buyPenaltyCard: Container;
    buyStrikerPriceText: Text;
    buyPenaltyPriceText: Text;
    gambleCard: Container;
    gambleGlow: Graphics;
    gambleAmountText: Text;
    gambleCtaText: Text;
  } {
    const goldBorder = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 1, y: 1 },
      colorStops: [
        { offset: 0, color: 0xffffff },
        { offset: 0.3, color: 0xfef08a },
        { offset: 0.7, color: 0xd97706 },
        { offset: 1, color: 0x78350f },
      ],
    });

    const createBuyCard = (
      y: number,
      topColor: number,
      bottomColor: number,
      title: string,
      sub: string,
      price: string,
      onClick: () => void,
    ) => {
      const card = new Container();
      card.position.set(96, y);
      card.eventMode = 'static';
      card.cursor = 'pointer';

      const bgGrad = new FillGradient({
        type: 'linear',
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        colorStops: [
          { offset: 0, color: topColor },
          { offset: 1, color: bottomColor },
        ],
      });

      const gfx = new Graphics();
      gfx
        .roundRect(-80, -62, 160, 124, 14)
        .fill(bgGrad)
        .stroke({ width: 4.5, fill: goldBorder });
      gfx
        .roundRect(-72, -54, 144, 108, 10)
        .stroke({ width: 1.2, color: 0xffffff, alpha: 0.35 });

      const titleText = new Text({
        text: title,
        style: {
          fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
          fontSize: 18,
          fontWeight: '900',
          fill: '#ffffff',
          align: 'center',
          dropShadow: { alpha: 0.85, angle: Math.PI / 2, blur: 4, color: '#000000', distance: 2 },
        },
      });
      titleText.anchor.set(0.5);
      titleText.position.set(0, -28);

      const subText = new Text({
        text: sub,
        style: {
          fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
          fontSize: 12,
          fontWeight: '900',
          fill: '#fef08a',
          letterSpacing: 1.2,
        },
      });
      subText.anchor.set(0.5);
      subText.position.set(0, 4);

      const priceText = new Text({
        text: price,
        style: {
          fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
          fontSize: 22,
          fontWeight: '900',
          fill: '#fffbeb',
          dropShadow: { alpha: 0.85, angle: Math.PI / 2, blur: 4, color: '#000000', distance: 2 },
        },
      });
      priceText.anchor.set(0.5);
      priceText.position.set(0, 34);

      card.addChild(gfx, titleText, subText, priceText);
      card.on('pointerover', () => gsap.to(card.scale, { x: 1.04, y: 1.04, duration: 0.12 }));
      card.on('pointerout', () => gsap.to(card.scale, { x: 1, y: 1, duration: 0.12 }));
      card.on('pointerdown', onClick);
      this.worldContainer.addChild(card);

      return { card, priceText };
    };

    const striker = createBuyCard(
      166,
      0x2563eb,
      0x1e3a8a,
      'BUY\n4-KICK',
      'VOLLEY FEATURE',
      `$${(initialBet * BUY_STRIKER_COST_MULT).toFixed(2)}`,
      () => this.callbacks.onSideBuyStriker(),
    );

    const penalty = createBuyCard(
      316,
      0x9333ea,
      0x581c87,
      'BUY\nPENALTY',
      'SHOOTOUT BONUS',
      `$${(initialBet * BUY_PENALTY_COST_MULT).toFixed(2)}`,
      () => this.callbacks.onSideBuyPenalty(),
    );

    const gambleCard = new Container();
    gambleCard.position.set(96, 488);

    const gambleGlow = new Graphics();
    gambleGlow
      .roundRect(-87, -81, 174, 162, 18)
      .fill({ color: 0x22d3ee, alpha: 0.35 })
      .stroke({ width: 4, color: 0x67e8f9 });
    gambleGlow.alpha = 0;

    const gGfx = new Graphics();
    gGfx
      .roundRect(-80, -74, 160, 148, 14)
      .fill({ color: 0x350734, alpha: 0.96 })
      .stroke({ width: 4.5, fill: goldBorder });
    gGfx
      .poly([6, -42, -16, 2, 2, 2, -10, 38, 20, -8, 2, -8])
      .fill({ color: 0xfef08a, alpha: 0.28 });

    const gambleCtaText = new Text({
      text: 'WIN POT',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 15,
        fontWeight: '900',
        fill: '#fef08a',
        letterSpacing: 1.5,
      },
    });
    gambleCtaText.anchor.set(0.5);
    gambleCtaText.position.set(0, -46);

    const gambleAmountText = new Text({
      text: '$0.00',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 24,
        fontWeight: '900',
        fill: '#ffffff',
        dropShadow: { alpha: 0.9, angle: Math.PI / 2, blur: 4, color: '#000000', distance: 2 },
      },
    });
    gambleAmountText.anchor.set(0.5);
    gambleAmountText.position.set(0, 42);

    gambleCard.addChild(gambleGlow, gGfx, gambleCtaText, gambleAmountText);
    gambleCard.on('pointerover', () => gsap.to(gambleCard.scale, { x: 1.05, y: 1.05, duration: 0.12 }));
    gambleCard.on('pointerout', () => gsap.to(gambleCard.scale, { x: 1, y: 1, duration: 0.12 }));
    gambleCard.on('pointerdown', () => this.callbacks.onSideOpenGamble());
    this.worldContainer.addChild(gambleCard);

    return {
      buyStrikerCard: striker.card,
      buyPenaltyCard: penalty.card,
      buyStrikerPriceText: striker.priceText,
      buyPenaltyPriceText: penalty.priceText,
      gambleCard,
      gambleGlow,
      gambleAmountText,
      gambleCtaText,
    };
  }

  private drawRightCrestLogo(): void {
    const cx = 1170;

    const line1 = new Text({
      text: 'STADIUM',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 28,
        fontWeight: '900',
        fill: '#fef08a',
        letterSpacing: 1.5,
        stroke: { color: '#451a03', width: 6 },
      },
    });
    line1.anchor.set(0.5);
    line1.position.set(cx, 78);

    const line2 = new Text({
      text: 'STRIKE',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 34,
        fontWeight: '900',
        fill: '#fffbeb',
        letterSpacing: 2,
        stroke: { color: '#451a03', width: 7 },
      },
    });
    line2.anchor.set(0.5);
    line2.position.set(cx, 112);

    const line3 = new Text({
      text: '2500',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 42,
        fontWeight: '900',
        fill: '#fde047',
        letterSpacing: 2,
        stroke: { color: '#78350f', width: 7 },
        dropShadow: { alpha: 0.85, angle: Math.PI / 2, blur: 6, color: '#000000', distance: 3 },
      },
    });
    line3.anchor.set(0.5);
    line3.position.set(cx, 152);

    this.worldContainer.addChild(line1, line2, line3);
  }
}
