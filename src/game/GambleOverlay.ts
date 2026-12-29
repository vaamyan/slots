import { Container, FillGradient, Graphics, Text } from 'pixi.js';
import gsap from 'gsap';
import { MockRgs } from '../services/MockRgs';
import { GamblePick } from '../types/rgs';
import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './SlotMachine';
import { SoundEngine } from './SoundEngine';

export class GambleOverlay extends Container {
  private readonly rgs: MockRgs;
  private readonly sound: SoundEngine;

  private readonly potText: Text;
  private readonly statusText: Text;
  private readonly coinContainer: Container;
  private readonly coinFace: Graphics;
  private readonly coinLabel: Text;
  private readonly goldBtn: Container;
  private readonly crimsonBtn: Container;
  private readonly collectBtn: Container;
  private readonly fxLayer: Container;

  private busy = false;
  private onBalanceChanged: ((balance: number, currentWin: number) => void) | null = null;
  private resolveSession: (() => void) | null = null;

  constructor(rgs: MockRgs, sound: SoundEngine) {
    super();
    this.rgs = rgs;
    this.sound = sound;
    this.visible = false;
    this.alpha = 0;

    const backdrop = new Graphics();
    backdrop.rect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT).fill({ color: 0x1a031d, alpha: 0.88 });
    this.addChild(backdrop);

    const goldTrim = new FillGradient({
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

    const panel = new Graphics();
    panel
      .roundRect(240, 56, 800, 608, 28)
      .fill({ color: 0x360836, alpha: 0.98 })
      .stroke({ width: 6, fill: goldTrim });
    this.addChild(panel);

    const title = new Text({
      text: '2X DOUBLE OR NOTHING',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 34,
        fontWeight: '900',
        fill: '#fef08a',
        letterSpacing: 3,
      },
    });
    title.anchor.set(0.5);
    title.position.set(VIRTUAL_WIDTH / 2, 108);

    const subtitle = new Text({
      text: 'CHOOSE GOLD OR CRIMSON — DOUBLE UP TO 5X',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 13,
        fontWeight: '800',
        fill: '#e9d5ff',
        letterSpacing: 2,
      },
    });
    subtitle.anchor.set(0.5);
    subtitle.position.set(VIRTUAL_WIDTH / 2, 144);

    const potBox = new Graphics();
    potBox
      .roundRect(450, 170, 380, 74, 16)
      .fill({ color: 0x1f0322 })
      .stroke({ width: 3, fill: goldTrim });
    this.addChild(potBox);

    this.potText = new Text({
      text: '$0.00',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 42,
        fontWeight: '900',
        fill: '#fffbeb',
      },
    });
    this.potText.anchor.set(0.5);
    this.potText.position.set(VIRTUAL_WIDTH / 2, 207);

    this.coinContainer = new Container();
    this.coinContainer.position.set(VIRTUAL_WIDTH / 2, 344);

    this.coinFace = new Graphics();
    this.drawCoin('GOLD');

    this.coinLabel = new Text({
      text: '2X',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 48,
        fontWeight: '900',
        fill: '#3b1c04',
      },
    });
    this.coinLabel.anchor.set(0.5);

    this.coinContainer.addChild(this.coinFace, this.coinLabel);

    this.statusText = new Text({
      text: 'CHOOSE YOUR SIDE',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 20,
        fontWeight: '900',
        fill: '#67e8f9',
        letterSpacing: 2,
      },
    });
    this.statusText.anchor.set(0.5);
    this.statusText.position.set(VIRTUAL_WIDTH / 2, 464);

    this.goldBtn = this.createChoiceButton('GOLD', 0xf59e0b, '#261302', 485, 534, () => {
      void this.handlePick('GOLD');
    });
    this.crimsonBtn = this.createChoiceButton('CRIMSON', 0xb91c1c, '#fffbeb', 795, 534, () => {
      void this.handlePick('EMERALD');
    });
    this.collectBtn = this.createChoiceButton('COLLECT WIN', 0x581c87, '#fef08a', 640, 616, () => {
      if (!this.busy) {
        void this.closeOverlay();
      }
    });

    this.fxLayer = new Container();

    this.addChild(
      title,
      subtitle,
      this.potText,
      this.coinContainer,
      this.statusText,
      this.goldBtn,
      this.crimsonBtn,
      this.collectBtn,
      this.fxLayer,
    );
  }

  public async open(onBalanceChanged: (balance: number, currentWin: number) => void): Promise<void> {
    this.onBalanceChanged = onBalanceChanged;
    this.busy = false;
    const pot = this.rgs.getGamblePot();
    this.potText.text = `$${pot.toFixed(2)}`;
    this.statusText.text = 'CHOOSE GOLD OR CRIMSON TO DOUBLE!';
    this.statusText.style.fill = '#67e8f9';
    this.drawCoin('GOLD');
    this.coinLabel.text = '2X';
    this.coinLabel.style.fill = '#3b1c04';
    this.coinLabel.style.fontSize = 48;
    this.setButtonsInteractive(true);

    this.visible = true;
    this.alpha = 0;
    await gsap.to(this, { alpha: 1, duration: 0.25, ease: 'power2.out' });

    return new Promise((resolve) => {
      this.resolveSession = resolve;
    });
  }

  private async handlePick(pick: GamblePick): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.setButtonsInteractive(false);
    this.statusText.text = 'FLIPPING...';
    this.statusText.style.fill = '#fef08a';
    this.sound.playCoinFlip();

    const [response] = await Promise.all([
      this.rgs.gambleDoubleOrNothing(pick),
      new Promise<void>((resolve) => {
        const tl = gsap.timeline({ onComplete: resolve });
        tl.to(this.coinContainer.scale, { x: 0.08, y: 1.15, duration: 0.08, repeat: 7, yoyo: true })
          .to(this.coinContainer, { y: 290, duration: 0.3, ease: 'power2.out' }, 0)
          .to(this.coinContainer, { y: 344, duration: 0.34, ease: 'bounce.out' }, 0.3);
      }),
    ]);

    this.coinContainer.scale.set(1);
    this.drawCoin(response.result);
    this.coinLabel.text = response.result === 'GOLD' ? 'GOLD' : 'RED';
    this.coinLabel.style.fill = response.result === 'GOLD' ? '#3b1c04' : '#fffbeb';
    this.coinLabel.style.fontSize = 34;

    this.onBalanceChanged?.(response.balance, response.currentWin);

    if (response.won) {
      this.sound.playWinFanfare(true);
      this.potText.text = `$${response.currentWin.toFixed(2)}`;
      this.statusText.text = response.canDoubleAgain
        ? 'DOUBLED! GO AGAIN OR COLLECT'
        : '5X MAX DOUBLED!';
      this.statusText.style.fill = '#4ade80';
      this.spawnBurst(0xfef08a);

      if (response.canDoubleAgain) {
        this.busy = false;
        this.setButtonsInteractive(true);
      } else {
        await new Promise((r) => gsap.delayedCall(1.1, r));
        await this.closeOverlay();
      }
    } else {
      this.sound.playPenaltySave();
      this.potText.text = '$0.00';
      this.statusText.text = 'HOUSE WINS';
      this.statusText.style.fill = '#f87171';
      this.spawnBurst(0xdc2626);
      await new Promise((r) => gsap.delayedCall(1.0, r));
      await this.closeOverlay();
    }
  }

  private async closeOverlay(): Promise<void> {
    this.busy = true;
    this.rgs.clearGamblePot();
    await gsap.to(this, { alpha: 0, duration: 0.24, ease: 'power2.in' });
    this.visible = false;
    this.resolveSession?.();
    this.resolveSession = null;
  }

  private setButtonsInteractive(enabled: boolean): void {
    this.goldBtn.alpha = enabled ? 1 : 0.4;
    this.crimsonBtn.alpha = enabled ? 1 : 0.4;
    this.collectBtn.alpha = enabled ? 1 : 0.4;
    this.goldBtn.eventMode = enabled ? 'static' : 'none';
    this.crimsonBtn.eventMode = enabled ? 'static' : 'none';
    this.collectBtn.eventMode = enabled ? 'static' : 'none';
  }

  private drawCoin(side: GamblePick): void {
    const color = side === 'GOLD' ? 0xf59e0b : 0xb91c1c;
    const rim = 0xfef08a;
    this.coinFace.clear();
    this.coinFace.circle(0, 0, 96).fill({ color, alpha: 0.28 });
    this.coinFace
      .circle(0, 0, 82)
      .fill({ color })
      .stroke({ width: 6, color: rim });
    this.coinFace.circle(0, 0, 66).stroke({ width: 2.5, color: 0x000000, alpha: 0.25 });
  }

  private createChoiceButton(
    label: string,
    bgColor: number,
    textColor: string,
    x: number,
    y: number,
    onClick: () => void,
  ): Container {
    const btn = new Container();
    btn.position.set(x, y);
    btn.eventMode = 'static';
    btn.cursor = 'pointer';

    const w = label === 'COLLECT WIN' ? 320 : 250;
    const h = label === 'COLLECT WIN' ? 54 : 68;

    const bg = new Graphics();
    bg.roundRect(-w / 2, -h / 2, w, h, 14)
      .fill({ color: bgColor })
      .stroke({ width: 3, color: 0xfef08a });

    const text = new Text({
      text: label,
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: label === 'COLLECT WIN' ? 19 : 24,
        fontWeight: '900',
        fill: textColor,
        letterSpacing: 2,
      },
    });
    text.anchor.set(0.5);

    btn.addChild(bg, text);
    btn.on('pointerover', () => gsap.to(btn.scale, { x: 1.05, y: 1.05, duration: 0.12 }));
    btn.on('pointerout', () => gsap.to(btn.scale, { x: 1, y: 1, duration: 0.12 }));
    btn.on('pointerdown', onClick);
    return btn;
  }

  private spawnBurst(color: number): void {
    for (let i = 0; i < 36; i++) {
      const spark = new Graphics();
      spark.circle(0, 0, 5 + Math.random() * 5).fill({ color });
      spark.position.set(VIRTUAL_WIDTH / 2, 344);
      this.fxLayer.addChild(spark);

      const angle = Math.random() * Math.PI * 2;
      const dist = 120 + Math.random() * 240;
      gsap.to(spark, {
        x: VIRTUAL_WIDTH / 2 + Math.cos(angle) * dist,
        y: 344 + Math.sin(angle) * dist,
        alpha: 0,
        duration: 0.7 + Math.random() * 0.35,
        ease: 'power2.out',
        onComplete: () => {
          spark.removeFromParent();
          spark.destroy();
        },
      });
    }
  }
}
