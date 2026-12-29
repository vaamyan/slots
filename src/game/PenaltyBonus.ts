import { Container, FillGradient, Graphics, Sprite, Text } from 'pixi.js';
import gsap from 'gsap';
import { MockRgs } from '../services/MockRgs';
import {
  PenaltyBonusStart,
  PenaltyShotResponse,
  PenaltyZoneConfig,
  PenaltyZoneId,
} from '../types/rgs';
import { GameAssets } from './assets';
import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './SlotMachine';
import { SoundEngine } from './SoundEngine';

interface Point {
  x: number;
  y: number;
}

const ZONE_COORDS: Readonly<Record<PenaltyZoneId, Point>> = {
  TOP_LEFT: { x: 446, y: 342 },
  TOP_CENTER: { x: 640, y: 336 },
  TOP_RIGHT: { x: 834, y: 342 },
  BOTTOM_LEFT: { x: 446, y: 444 },
  BOTTOM_CENTER: { x: 640, y: 444 },
  BOTTOM_RIGHT: { x: 834, y: 444 },
};

const KEEPER_HOME: Point = { x: 640, y: 416 };
const BALL_SPOT: Point = { x: 640, y: 562 };

interface TargetButton {
  zone: PenaltyZoneConfig;
  container: Container;
  ring: Graphics;
}

export class PenaltyBonus extends Container {
  private readonly rgs: MockRgs;
  private readonly assets: GameAssets;
  private readonly sound: SoundEngine;

  private readonly keeperSprite: Sprite;
  private readonly keeperIdleTween: gsap.core.Tween;
  private readonly targetsLayer: Container;
  private readonly targetButtons: TargetButton[] = [];
  private readonly ballContainer: Container;
  private readonly ballShadow: Graphics;
  private readonly fxLayer: Container;

  private readonly meterContainer: Container;
  private readonly meterCursor: Graphics;
  private readonly meterState = { t: 0 };
  private meterTween: gsap.core.Tween | null = null;

  private readonly headerTitle: Text;
  private readonly headerSub: Text;
  private readonly shotsBadgeText: Text;
  private readonly bonusWinText: Text;
  private readonly calloutContainer: Container;
  private readonly calloutText: Text;

  private phase: 'PICK_ZONE' | 'TIMING' | 'ANIMATING' | 'DONE' = 'DONE';
  private selectedZone: PenaltyZoneId | null = null;
  private shotsHistory: string[] = [];
  private shotsTotal = 3;
  private onBalanceUpdate: ((balance: number, bonusWin: number) => void) | null = null;
  private resolveSession: ((totalWin: number) => void) | null = null;

  private readonly handleGlobalPointerDown: () => void;
  private readonly handleKeyDown: (event: KeyboardEvent) => void;

  constructor(rgs: MockRgs, assets: GameAssets, sound: SoundEngine) {
    super();
    this.rgs = rgs;
    this.assets = assets;
    this.sound = sound;
    this.visible = false;
    this.alpha = 0;

    const bg = new Sprite(assets.penaltyBg);
    bg.anchor.set(0.5);
    bg.position.set(VIRTUAL_WIDTH / 2, VIRTUAL_HEIGHT / 2);
    const bgScale = Math.max(
      VIRTUAL_WIDTH / assets.penaltyBg.width,
      VIRTUAL_HEIGHT / assets.penaltyBg.height,
    );
    bg.scale.set(bgScale);
    this.addChild(bg);

    const goldGrad = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 1, y: 1 },
      colorStops: [
        { offset: 0, color: 0xffffff },
        { offset: 0.3, color: 0xfef08a },
        { offset: 0.65, color: 0xd97706 },
        { offset: 1, color: 0xfde047 },
      ],
    });

    this.keeperSprite = new Sprite(assets.goalkeeper);
    this.keeperSprite.anchor.set(0.5, 0.56);
    this.keeperSprite.position.set(KEEPER_HOME.x, KEEPER_HOME.y);
    const keeperScale = 228 / Math.max(1, assets.goalkeeper.height);
    this.keeperSprite.scale.set(keeperScale);
    this.addChild(this.keeperSprite);

    this.keeperIdleTween = gsap.to(this.keeperSprite, {
      y: KEEPER_HOME.y - 7,
      duration: 0.55,
      repeat: -1,
      yoyo: true,
      ease: 'sine.inOut',
      paused: true,
    });

    this.targetsLayer = new Container();
    this.addChild(this.targetsLayer);

    this.ballShadow = new Graphics();
    this.ballShadow.ellipse(0, 0, 36, 11).fill({ color: 0x000000, alpha: 0.58 });
    this.ballShadow.position.set(BALL_SPOT.x, BALL_SPOT.y + 30);
    this.addChild(this.ballShadow);

    this.ballContainer = this.createBallSprite();
    this.ballContainer.position.set(BALL_SPOT.x, BALL_SPOT.y);
    this.addChild(this.ballContainer);

    this.fxLayer = new Container();
    this.addChild(this.fxLayer);

    this.meterContainer = new Container();
    this.meterContainer.position.set(VIRTUAL_WIDTH / 2, 650);
    this.meterContainer.visible = false;

    const meterFrame = new Graphics();
    meterFrame
      .roundRect(-240, -24, 480, 48, 24)
      .fill({ color: 0x260628, alpha: 0.94 })
      .stroke({ width: 3, fill: goldGrad });
    meterFrame.roundRect(-216, -11, 432, 22, 11).fill({ color: 0x991b1b });
    meterFrame.roundRect(-148, -11, 296, 22, 11).fill({ color: 0xd97706 });
    meterFrame.roundRect(-80, -11, 160, 22, 11).fill({ color: 0x16a34a });
    meterFrame.roundRect(-28, -11, 56, 22, 8).fill({ color: 0xfef08a });

    this.meterCursor = new Graphics();
    this.meterCursor
      .roundRect(-6, -20, 12, 40, 6)
      .fill({ color: 0xffffff })
      .stroke({ width: 2, color: 0x260628 });

    const meterHint = new Text({
      text: 'CLICK OR PRESS SPACE IN THE SWEET SPOT!',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 13,
        fontWeight: '900',
        fill: '#fef08a',
        letterSpacing: 1.5,
      },
    });
    meterHint.anchor.set(0.5);
    meterHint.position.set(0, -38);

    this.meterContainer.addChild(meterFrame, this.meterCursor, meterHint);
    this.addChild(this.meterContainer);

    const topPanel = new Graphics();
    topPanel
      .roundRect(VIRTUAL_WIDTH / 2 - 270, 16, 540, 74, 20)
      .fill({ color: 0x2e0832, alpha: 0.95 })
      .stroke({ width: 3.5, fill: goldGrad });
    this.addChild(topPanel);

    this.headerTitle = new Text({
      text: 'PENALTY SHOOTOUT BONUS',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 25,
        fontWeight: '900',
        fill: '#fef08a',
        letterSpacing: 3,
      },
    });
    this.headerTitle.anchor.set(0.5);
    this.headerTitle.position.set(VIRTUAL_WIDTH / 2, 40);

    this.headerSub = new Text({
      text: 'STEP 1: PICK A TARGET INSIDE THE GOAL',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 12,
        fontWeight: '800',
        fill: '#e9d5ff',
        letterSpacing: 1.8,
      },
    });
    this.headerSub.anchor.set(0.5);
    this.headerSub.position.set(VIRTUAL_WIDTH / 2, 68);

    const leftPill = new Graphics();
    leftPill
      .roundRect(38, 22, 236, 60, 14)
      .fill({ color: 0x2e0832, alpha: 0.94 })
      .stroke({ width: 2.5, fill: goldGrad });

    this.shotsBadgeText = new Text({
      text: 'SHOTS: [ -  -  - ]',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 18,
        fontWeight: '900',
        fill: '#ffffff',
        letterSpacing: 1.2,
      },
    });
    this.shotsBadgeText.anchor.set(0.5);
    this.shotsBadgeText.position.set(156, 52);

    const rightPill = new Graphics();
    rightPill
      .roundRect(VIRTUAL_WIDTH - 274, 22, 236, 60, 14)
      .fill({ color: 0x2e0832, alpha: 0.94 })
      .stroke({ width: 2.5, fill: goldGrad });

    this.bonusWinText = new Text({
      text: 'BONUS: $0.00',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 18,
        fontWeight: '900',
        fill: '#fef08a',
        letterSpacing: 1,
      },
    });
    this.bonusWinText.anchor.set(0.5);
    this.bonusWinText.position.set(VIRTUAL_WIDTH - 156, 52);

    this.addChild(
      this.headerTitle,
      this.headerSub,
      leftPill,
      this.shotsBadgeText,
      rightPill,
      this.bonusWinText,
    );

    this.calloutContainer = new Container();
    this.calloutContainer.position.set(VIRTUAL_WIDTH / 2, 236);
    this.calloutContainer.alpha = 0;

    const calloutBg = new Graphics();
    calloutBg
      .roundRect(-280, -48, 560, 96, 22)
      .fill({ color: 0x2b0730, alpha: 0.96 })
      .stroke({ width: 4, fill: goldGrad });

    this.calloutText = new Text({
      text: '',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 36,
        fontWeight: '900',
        fill: '#fef08a',
        letterSpacing: 2,
      },
    });
    this.calloutText.anchor.set(0.5);
    this.calloutContainer.addChild(calloutBg, this.calloutText);
    this.addChild(this.calloutContainer);

    this.eventMode = 'static';
    this.hitArea = {
      contains: (x: number, y: number) =>
        x >= 0 && x <= VIRTUAL_WIDTH && y >= 0 && y <= VIRTUAL_HEIGHT,
    };

    this.handleGlobalPointerDown = () => {
      if (this.phase === 'TIMING') {
        void this.lockShot();
      }
    };
    this.on('pointerdown', this.handleGlobalPointerDown);

    this.handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space' && !event.repeat && this.phase === 'TIMING') {
        event.preventDefault();
        void this.lockShot();
      }
    };
    window.addEventListener('keydown', this.handleKeyDown);
  }

  public async play(
    bet: number,
    chargeBuyCost: boolean,
    onBalanceUpdate: (balance: number, bonusWin: number) => void,
  ): Promise<number> {
    this.onBalanceUpdate = onBalanceUpdate;
    const startData = await this.rgs.startPenaltyBonus(bet, chargeBuyCost);
    onBalanceUpdate(this.rgs.getBalance(), 0);
    this.setupSession(startData);

    this.visible = true;
    this.alpha = 0;
    await gsap.to(this, { alpha: 1, duration: 0.35, ease: 'power2.out' });

    return new Promise((resolve) => {
      this.resolveSession = resolve;
    });
  }

  private setupSession(startData: PenaltyBonusStart): void {
    this.shotsTotal = startData.shotsTotal;
    this.shotsHistory = [];
    this.selectedZone = null;
    this.bonusWinText.text = 'BONUS: $0.00';
    this.updateShotsHud();

    this.targetsLayer.removeChildren();
    this.targetButtons.length = 0;

    for (const zone of startData.zones) {
      const point = ZONE_COORDS[zone.id];
      const container = new Container();
      container.position.set(point.x, point.y);
      container.eventMode = 'static';
      container.cursor = 'pointer';

      const ring = new Graphics();
      this.drawTargetRing(ring, false);

      const multText = new Text({
        text: `x${zone.multiplier}`,
        style: {
          fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
          fontSize: 22,
          fontWeight: '900',
          fill: '#fef08a',
          dropShadow: {
            alpha: 0.9,
            angle: Math.PI / 2,
            blur: 5,
            color: '#000000',
            distance: 2,
          },
        },
      });
      multText.anchor.set(0.5);
      multText.position.set(0, -6);

      const zoneLabel = new Text({
        text: zone.label,
        style: {
          fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
          fontSize: 10,
          fontWeight: '800',
          fill: '#f3e8ff',
          letterSpacing: 1,
        },
      });
      zoneLabel.anchor.set(0.5);
      zoneLabel.position.set(0, 16);

      container.addChild(ring, multText, zoneLabel);

      container.on('pointerover', () => {
        if (this.phase === 'PICK_ZONE') {
          gsap.to(container.scale, { x: 1.14, y: 1.14, duration: 0.15 });
          this.drawTargetRing(ring, true);
        }
      });

      container.on('pointerout', () => {
        if (this.phase === 'PICK_ZONE') {
          gsap.to(container.scale, { x: 1, y: 1, duration: 0.15 });
          this.drawTargetRing(ring, false);
        }
      });

      container.on('pointerdown', (event) => {
        if (this.phase !== 'PICK_ZONE') return;
        event.stopPropagation();
        this.selectZone(zone.id);
      });

      this.targetsLayer.addChild(container);
      this.targetButtons.push({ zone, container, ring });
    }

    this.resetRoundEntities();
    this.beginZoneSelection();
  }

  private drawTargetRing(graphics: Graphics, active: boolean): void {
    graphics.clear();
    graphics
      .circle(0, 0, 42)
      .fill({ color: active ? 0x92400e : 0x2b0730, alpha: active ? 0.78 : 0.72 })
      .stroke({ width: active ? 4 : 2.5, color: active ? 0x67e8f9 : 0xfef08a });
    graphics
      .circle(0, 0, 30)
      .stroke({ width: 1.2, color: 0xffffff, alpha: active ? 0.8 : 0.35 });
  }

  private beginZoneSelection(): void {
    this.phase = 'PICK_ZONE';
    this.selectedZone = null;
    this.meterContainer.visible = false;
    this.headerSub.text = 'STEP 1: PICK A TARGET INSIDE THE GOAL';

    for (const target of this.targetButtons) {
      target.container.visible = true;
      target.container.alpha = 1;
      target.container.scale.set(1);
      this.drawTargetRing(target.ring, false);
    }

    this.keeperIdleTween.play();
  }

  private selectZone(zoneId: PenaltyZoneId): void {
    this.selectedZone = zoneId;
    this.phase = 'TIMING';
    this.headerSub.text = 'STEP 2: LOCK YOUR SHOT IN THE SWEET SPOT!';

    for (const target of this.targetButtons) {
      const isPicked = target.zone.id === zoneId;
      target.container.alpha = isPicked ? 1 : 0.2;
      if (isPicked) {
        this.drawTargetRing(target.ring, true);
        gsap.to(target.container.scale, { x: 1.18, y: 1.18, duration: 0.2, ease: 'back.out(2)' });
      }
    }

    this.meterContainer.visible = true;
    this.meterState.t = -1;
    this.meterCursor.x = -208;

    this.meterTween?.kill();
    this.meterTween = gsap.to(this.meterState, {
      t: 1,
      duration: 0.92,
      repeat: -1,
      yoyo: true,
      ease: 'sine.inOut',
      onUpdate: () => {
        this.meterCursor.x = this.meterState.t * 208;
      },
    });
  }

  private async lockShot(): Promise<void> {
    if (this.phase !== 'TIMING' || !this.selectedZone) return;
    this.phase = 'ANIMATING';

    this.meterTween?.kill();
    this.meterTween = null;

    const precision = 1 - Math.abs(this.meterState.t);
    const zoneId = this.selectedZone;

    this.sound.playKickImpact(2);
    const result = await this.rgs.shootPenalty(zoneId, precision);
    await this.animateShotAndDive(result);

    this.shotsHistory.push(result.isGoal ? 'GOAL' : 'SAVE');
    this.updateShotsHud();
    this.bonusWinText.text = `BONUS: $${result.totalBonusWin.toFixed(2)}`;
    this.onBalanceUpdate?.(result.balance, result.totalBonusWin);

    if (result.shotsRemaining > 0) {
      this.resetRoundEntities();
      this.beginZoneSelection();
    } else {
      this.phase = 'DONE';
      await this.showCallout(
        result.totalBonusWin > 0
          ? `BONUS WIN $${result.totalBonusWin.toFixed(2)}`
          : 'SHOOTOUT COMPLETE',
        1.35,
      );
      await gsap.to(this, { alpha: 0, duration: 0.35, ease: 'power2.in' });
      this.visible = false;
      this.keeperIdleTween.pause();
      this.resolveSession?.(result.totalBonusWin);
      this.resolveSession = null;
    }
  }

  private async animateShotAndDive(result: PenaltyShotResponse): Promise<void> {
    this.keeperIdleTween.pause();
    this.meterContainer.visible = false;
    for (const target of this.targetButtons) {
      target.container.visible = false;
    }

    const targetPos = ZONE_COORDS[result.targetZone];
    const divePos = ZONE_COORDS[result.keeperDiveZone];

    const diveRotation =
      divePos.x < KEEPER_HOME.x - 40 ? -0.78 : divePos.x > KEEPER_HOME.x + 40 ? 0.78 : 0;

    const keeperAnim = gsap.to(this.keeperSprite, {
      x: divePos.x,
      y: divePos.y + 18,
      rotation: diveRotation,
      duration: 0.44,
      ease: 'power2.out',
    });

    const ballAnim = new Promise<void>((resolve) => {
      const startX = BALL_SPOT.x;
      const startY = BALL_SPOT.y;
      const progress = { p: 0 };

      gsap.to(this.ballShadow, { alpha: 0, duration: 0.25 });

      gsap.to(progress, {
        p: 1,
        duration: 0.48,
        ease: 'power2.out',
        onUpdate: () => {
          const p = progress.p;
          const arcLift = Math.sin(p * Math.PI) * 95;
          this.ballContainer.x = startX + (targetPos.x - startX) * p;
          this.ballContainer.y = startY + (targetPos.y - startY) * p - arcLift;
          this.ballContainer.scale.set(1 - p * 0.56);
          this.ballContainer.rotation = p * 11;
          this.spawnTrailSpark(this.ballContainer.x, this.ballContainer.y);
        },
        onComplete: () => {
          if (!result.isGoal) {
            gsap.to(this.ballContainer, {
              x: targetPos.x + (targetPos.x < VIRTUAL_WIDTH / 2 ? -140 : 140),
              y: targetPos.y + 140,
              alpha: 0,
              duration: 0.38,
              ease: 'power2.out',
            });
          }
          resolve();
        },
      });
    });

    await Promise.all([keeperAnim, ballAnim]);

    if (result.isGoal) {
      this.sound.playPenaltyGoal();
      this.playScreenShake();
      this.spawnGoalGoldBurst(targetPos.x, targetPos.y);
      const label = result.perfectShot
        ? `TOP BINS GOAL! +$${result.shotWin.toFixed(2)}`
        : `GOAL! +$${result.shotWin.toFixed(2)}`;
      await this.showCallout(label, 1.05);
    } else {
      this.sound.playPenaltySave();
      await this.showCallout('KEEPER SAVED!', 0.9);
    }
  }

  private showCallout(text: string, holdSec: number): Promise<void> {
    this.calloutText.text = text;
    gsap.killTweensOf(this.calloutContainer);
    gsap.killTweensOf(this.calloutContainer.scale);
    this.calloutContainer.alpha = 0;
    this.calloutContainer.scale.set(0.65);

    return new Promise((resolve) => {
      const tl = gsap.timeline({ onComplete: resolve });
      tl.to(this.calloutContainer, { alpha: 1, duration: 0.18, ease: 'power2.out' }, 0)
        .to(this.calloutContainer.scale, { x: 1, y: 1, duration: 0.28, ease: 'back.out(1.8)' }, 0)
        .to(this.calloutContainer, { alpha: 0, duration: 0.22, ease: 'power1.in' }, `+=${holdSec}`);
    });
  }

  private resetRoundEntities(): void {
    gsap.killTweensOf(this.keeperSprite);
    gsap.killTweensOf(this.ballContainer);
    gsap.killTweensOf(this.ballContainer.scale);
    gsap.killTweensOf(this.ballShadow);

    this.keeperSprite.position.set(KEEPER_HOME.x, KEEPER_HOME.y);
    this.keeperSprite.rotation = 0;

    this.ballContainer.position.set(BALL_SPOT.x, BALL_SPOT.y);
    this.ballContainer.scale.set(1);
    this.ballContainer.rotation = 0;
    this.ballContainer.alpha = 1;
    this.ballShadow.alpha = 0.58;
  }

  private updateShotsHud(): void {
    const icons = [];
    for (let i = 0; i < this.shotsTotal; i++) {
      const entry = this.shotsHistory[i];
      icons.push(entry === 'GOAL' ? 'G' : entry === 'SAVE' ? 'X' : '-');
    }
    this.shotsBadgeText.text = `SHOTS: [ ${icons.join('  ')} ]`;
  }

  private createBallSprite(): Container {
    const container = new Container();
    const radius = 34;

    const sprite = new Sprite(this.assets.symbols.BALL);
    sprite.anchor.set(0.5);
    const scale =
      (radius * 2.15) /
      Math.min(this.assets.symbols.BALL.width, this.assets.symbols.BALL.height);
    sprite.scale.set(scale);

    container.addChild(sprite);
    return container;
  }

  private spawnTrailSpark(x: number, y: number): void {
    const spark = new Graphics();
    spark.circle(0, 0, 5 + Math.random() * 4).fill({ color: 0xfef08a, alpha: 0.88 });
    spark.position.set(x + (Math.random() - 0.5) * 14, y + (Math.random() - 0.5) * 14);
    this.fxLayer.addChild(spark);

    gsap.to(spark, {
      alpha: 0,
      scale: 0.1,
      duration: 0.28,
      ease: 'power2.out',
      onComplete: () => {
        spark.removeFromParent();
        spark.destroy();
      },
    });
  }

  private spawnGoalGoldBurst(originX: number, originY: number): void {
    const colors = [0xfffbeb, 0xfef08a, 0xf59e0b, 0x67e8f9];
    for (let i = 0; i < 42; i++) {
      const bit = new Graphics();
      const color = colors[i % colors.length] ?? 0xfef08a;
      bit.roundRect(-5, -3, 10, 6, 2).fill({ color });
      bit.position.set(originX, originY);
      this.fxLayer.addChild(bit);

      const angle = Math.random() * Math.PI * 2;
      const dist = 100 + Math.random() * 240;
      gsap.to(bit, {
        x: originX + Math.cos(angle) * dist,
        y: originY + Math.sin(angle) * dist + 70,
        rotation: (Math.random() - 0.5) * 14,
        alpha: 0,
        duration: 0.75 + Math.random() * 0.45,
        ease: 'power2.out',
        onComplete: () => {
          bit.removeFromParent();
          bit.destroy();
        },
      });
    }
  }

  private playScreenShake(): void {
    const tl = gsap.timeline();
    tl.to(this, { x: -8, y: 5, duration: 0.04 })
      .to(this, { x: 8, y: -5, duration: 0.04 })
      .to(this, { x: -5, y: 3, duration: 0.04 })
      .to(this, { x: 0, y: 0, duration: 0.05 });
  }
}
