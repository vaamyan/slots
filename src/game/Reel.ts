import { BlurFilter, Container, Graphics, Texture } from 'pixi.js';
import gsap from 'gsap';
import { ALL_SYMBOLS, ROW_COUNT, SymbolId } from '../types/rgs';
import { SYMBOL_HEIGHT, SYMBOL_WIDTH, SymbolView } from './SymbolView';

const BUFFER_TOP = 1;
const BUFFER_BOTTOM = 1;
const TOTAL_SLOTS = ROW_COUNT + BUFFER_TOP + BUFFER_BOTTOM;

const SPIN_SPEED_SYMBOLS_PER_SEC = 20;
const DECEL_STEPS = 6;
const MAX_BLUR_Y = 7;

function randomFiller(): SymbolId {
  const index = Math.floor(Math.random() * ALL_SYMBOLS.length);
  return ALL_SYMBOLS[index] ?? 'SHIELD';
}

export class Reel extends Container {
  private readonly strip: Container;
  private readonly maskGraphics: Graphics;
  private readonly blurFilter: BlurFilter;
  private readonly slots: SymbolView[] = [];

  private readonly scrollState = { position: 0 };
  private stepIndex = 0;
  private maxStepLimit: number | null = null;
  private pendingStopQueue: SymbolId[] = [];

  private spinTween: gsap.core.Tween | null = null;
  private blurTween: gsap.core.Tween | null = null;
  private delayCall: gsap.core.Tween | null = null;

  constructor(
    initialColumn: readonly SymbolId[],
    textures: Readonly<Record<SymbolId, Texture>>,
  ) {
    super();

    this.strip = new Container();
    this.maskGraphics = new Graphics();
    this.maskGraphics
      .rect(0, 0, SYMBOL_WIDTH, SYMBOL_HEIGHT * ROW_COUNT)
      .fill({ color: 0xffffff });

    this.strip.mask = this.maskGraphics;
    this.addChild(this.strip, this.maskGraphics);

    this.blurFilter = new BlurFilter({
      strengthX: 0,
      strengthY: 0,
      quality: 2,
    });

    for (let i = 0; i < TOTAL_SLOTS; i++) {
      const symbolId: SymbolId =
        i >= BUFFER_TOP && i < BUFFER_TOP + ROW_COUNT
          ? (initialColumn[i - BUFFER_TOP] ?? randomFiller())
          : randomFiller();

      const view = new SymbolView(symbolId, textures);
      view.x = SYMBOL_WIDTH / 2;
      this.slots.push(view);
      this.strip.addChild(view);
    }

    this.layoutSlots();
  }

  public startSpin(staggerDelaySec = 0, turbo = false): void {
    this.resetAllSymbolVisuals();
    this.killActiveAnimations();

    this.scrollState.position = 0;
    this.stepIndex = 0;
    this.maxStepLimit = null;
    this.pendingStopQueue = [];

    const speed = turbo ? SPIN_SPEED_SYMBOLS_PER_SEC * 1.45 : SPIN_SPEED_SYMBOLS_PER_SEC;

    const beginLoop = () => {
      this.strip.filters = [this.blurFilter];
      this.blurTween = gsap.to(this.blurFilter, {
        strengthY: MAX_BLUR_Y,
        duration: turbo ? 0.12 : 0.2,
        ease: 'power2.in',
      });

      this.spinTween = gsap.to(this.scrollState, {
        position: `+=${speed}`,
        duration: 1,
        ease: 'none',
        repeat: -1,
        repeatRefresh: true,
        onUpdate: () => this.syncScroll(),
      });
    };

    if (staggerDelaySec > 0) {
      this.delayCall = gsap.delayedCall(staggerDelaySec, beginLoop);
    } else {
      beginLoop();
    }
  }

  public stop(
    targetColumn: readonly SymbolId[],
    cascadeDelaySec: number,
    turbo = false,
    onStopComplete?: () => void,
  ): Promise<void> {
    const decelDuration = turbo ? 0.34 : 0.58;

    return new Promise((resolve) => {
      const executeDeceleration = () => {
        this.spinTween?.kill();
        this.spinTween = null;

        this.syncScroll();

        const targetStep = this.stepIndex + DECEL_STEPS;
        this.maxStepLimit = targetStep;

        const s0 = targetColumn[0] ?? 'SHIELD';
        const s1 = targetColumn[1] ?? 'SHIELD';
        const s2 = targetColumn[2] ?? 'SHIELD';

        const leadingFillersCount = Math.max(0, DECEL_STEPS - (ROW_COUNT + 1));
        this.pendingStopQueue = [];
        for (let i = 0; i < leadingFillersCount; i++) {
          this.pendingStopQueue.push(randomFiller());
        }
        this.pendingStopQueue.push(s2, s1, s0, randomFiller());

        this.blurTween?.kill();
        this.blurTween = gsap.to(this.blurFilter, {
          strengthY: 0,
          duration: decelDuration * 0.65,
          ease: 'power2.out',
        });

        this.spinTween = gsap.to(this.scrollState, {
          position: targetStep,
          duration: decelDuration,
          ease: 'back.out(1.4)',
          onUpdate: () => this.syncScroll(),
          onComplete: () => {
            this.scrollState.position = targetStep;
            this.syncScroll();

            this.scrollState.position = 0;
            this.stepIndex = 0;
            this.maxStepLimit = null;
            this.pendingStopQueue = [];
            this.blurFilter.strengthY = 0;
            this.strip.filters = [];
            this.layoutSlots();

            this.spinTween = null;
            onStopComplete?.();
            resolve();
          },
        });
      };

      if (cascadeDelaySec > 0) {
        this.delayCall = gsap.delayedCall(cascadeDelaySec, executeDeceleration);
      } else {
        executeDeceleration();
      }
    });
  }

  public getVisibleSymbolView(row: number): SymbolView | undefined {
    if (row < 0 || row >= ROW_COUNT) return undefined;
    return this.slots[row + BUFFER_TOP];
  }

  public resetAllSymbolVisuals(): void {
    for (const view of this.slots) {
      view.stopWinAnimation();
    }
  }

  public setNonWinningDimmed(winningRows: ReadonlySet<number>): void {
    for (let row = 0; row < ROW_COUNT; row++) {
      const view = this.slots[row + BUFFER_TOP];
      if (!view) continue;
      view.setDimmed(!winningRows.has(row));
    }
  }

  private syncScroll(): void {
    const rawTargetStep = Math.floor(this.scrollState.position);
    const clampedStep =
      this.maxStepLimit !== null
        ? Math.min(rawTargetStep, this.maxStepLimit)
        : rawTargetStep;

    while (this.stepIndex < clampedStep) {
      this.shiftStripDownByOne();
      this.stepIndex += 1;
    }

    this.layoutSlots();
  }

  private shiftStripDownByOne(): void {
    const recycled = this.slots.pop();
    if (!recycled) return;

    const nextSymbol = this.pendingStopQueue.shift() ?? randomFiller();
    recycled.setSymbol(nextSymbol);
    this.slots.unshift(recycled);
  }

  private layoutSlots(): void {
    const offset = this.scrollState.position - this.stepIndex;
    for (let i = 0; i < this.slots.length; i++) {
      const view = this.slots[i];
      if (!view) continue;
      view.y = (i - BUFFER_TOP + offset) * SYMBOL_HEIGHT + SYMBOL_HEIGHT / 2;
    }
  }

  private killActiveAnimations(): void {
    this.delayCall?.kill();
    this.delayCall = null;
    this.spinTween?.kill();
    this.spinTween = null;
    this.blurTween?.kill();
    this.blurTween = null;
    this.blurFilter.strengthY = 0;
    this.strip.filters = [];
  }
}
