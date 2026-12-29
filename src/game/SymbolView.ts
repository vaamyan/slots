import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import gsap from 'gsap';
import { SymbolId } from '../types/rgs';

export const SYMBOL_WIDTH = 166;
export const SYMBOL_HEIGHT = 158;

const ICON_SIZE = 138;

export class SymbolView extends Container {
  private readonly textures: Readonly<Record<SymbolId, Texture>>;
  private symbolId: SymbolId;

  private readonly electricFrame: Graphics;
  private readonly artworkSprite: Sprite;
  private readonly flashOverlay: Graphics;
  private readonly specialText: Text;
  private readonly multContainer: Container;
  private readonly multBg: Graphics;
  private readonly multLabel: Text;

  private winTween: gsap.core.Tween | null = null;
  private glowTween: gsap.core.Tween | null = null;

  constructor(initialSymbol: SymbolId, textures: Readonly<Record<SymbolId, Texture>>) {
    super();
    this.textures = textures;
    this.symbolId = initialSymbol;

    const fw = SYMBOL_WIDTH - 6;
    const fh = SYMBOL_HEIGHT - 6;

    this.electricFrame = new Graphics();
    this.electricFrame
      .roundRect(-fw / 2, -fh / 2, fw, fh, 10)
      .fill({ color: 0x38bdf8, alpha: 0.16 })
      .stroke({ width: 9, color: 0x22d3ee, alpha: 0.45 })
      .stroke({ width: 4, color: 0x67e8f9, alpha: 0.95 })
      .stroke({ width: 1.8, color: 0xffffff, alpha: 1 });
    this.electricFrame.alpha = 0;

    this.artworkSprite = new Sprite(textures[initialSymbol]);
    this.artworkSprite.anchor.set(0.5);

    this.flashOverlay = new Graphics();
    this.flashOverlay.circle(0, 0, ICON_SIZE * 0.46).fill({ color: 0xfffbeb });
    this.flashOverlay.alpha = 0;

    this.specialText = new Text({
      text: '',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 28,
        fontWeight: '900',
        fill: '#fef08a',
        letterSpacing: 1.5,
        stroke: { color: '#451a03', width: 6 },
        dropShadow: {
          alpha: 0.95,
          angle: Math.PI / 2,
          blur: 6,
          color: '#000000',
          distance: 3,
        },
      },
    });
    this.specialText.anchor.set(0.5);
    this.specialText.position.set(0, ICON_SIZE * 0.36);

    this.multContainer = new Container();
    this.multContainer.position.set(ICON_SIZE * 0.32, -ICON_SIZE * 0.32);
    this.multContainer.visible = false;
    this.multBg = new Graphics();
    this.multBg
      .circle(0, 0, 26)
      .fill({ color: 0xdc2626 })
      .stroke({ width: 3.5, color: 0xfef08a });
    this.multLabel = new Text({
      text: '',
      style: {
        fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        fontSize: 18,
        fontWeight: '900',
        fill: '#fffbeb',
      },
    });
    this.multLabel.anchor.set(0.5);
    this.multContainer.addChild(this.multBg, this.multLabel);

    this.addChild(
      this.electricFrame,
      this.artworkSprite,
      this.flashOverlay,
      this.specialText,
      this.multContainer,
    );

    this.renderSymbol(initialSymbol);
  }

  public getSymbolId(): SymbolId {
    return this.symbolId;
  }

  public setSymbol(id: SymbolId): void {
    if (this.symbolId === id) return;
    this.symbolId = id;
    this.renderSymbol(id);
  }

  public setMultiplier(multiplier: number | null): void {
    if (multiplier && multiplier >= 1) {
      this.multLabel.text = `${multiplier}X`;
      this.multContainer.visible = true;
      this.multContainer.scale.set(0.15);
      gsap.to(this.multContainer.scale, {
        x: 1,
        y: 1,
        duration: 0.34,
        ease: 'back.out(2.2)',
      });
    } else {
      this.multContainer.visible = false;
    }
  }

  public playStrikeTransform(newSymbol: SymbolId, multiplier: number): void {
    this.setSymbol(newSymbol);
    if (multiplier >= 1) {
      this.setMultiplier(multiplier);
    }

    this.flashOverlay.alpha = 0.95;
    this.electricFrame.alpha = 1;
    this.scale.set(1.25);

    gsap.to(this.flashOverlay, {
      alpha: 0,
      duration: 0.35,
      ease: 'power2.out',
    });
    gsap.to(this.scale, {
      x: 1,
      y: 1,
      duration: 0.42,
      ease: 'back.out(2)',
    });
    gsap.to(this.electricFrame, {
      alpha: 0.78,
      duration: 0.45,
      ease: 'power2.out',
    });
  }

  public playWinPulse(durationSeconds = 1.15): Promise<void> {
    this.stopWinAnimation(false);
    this.alpha = 1;
    this.electricFrame.alpha = 0.55;

    return new Promise((resolve) => {
      this.glowTween = gsap.to(this.electricFrame, {
        alpha: 1,
        duration: 0.16,
        repeat: 7,
        yoyo: true,
        ease: 'sine.inOut',
      });

      this.winTween = gsap.to(this.scale, {
        x: 1.12,
        y: 1.12,
        duration: durationSeconds / 4,
        repeat: 3,
        yoyo: true,
        ease: 'sine.inOut',
        onComplete: () => {
          this.scale.set(1);
          this.electricFrame.alpha = 0.9;
          resolve();
        },
      });
    });
  }

  public setDimmed(dimmed: boolean): void {
    gsap.to(this, {
      alpha: dimmed ? 0.58 : 1,
      duration: 0.18,
      ease: 'power1.out',
      overwrite: 'auto',
    });
  }

  public stopWinAnimation(clearMultiplier = true): void {
    this.winTween?.kill();
    this.winTween = null;
    this.glowTween?.kill();
    this.glowTween = null;
    gsap.killTweensOf(this);
    gsap.killTweensOf(this.scale);
    gsap.killTweensOf(this.flashOverlay);
    this.scale.set(1);
    this.alpha = 1;
    this.electricFrame.alpha = 0;
    this.flashOverlay.alpha = 0;
    if (clearMultiplier) {
      this.multContainer.visible = false;
    }
  }

  private renderSymbol(id: SymbolId): void {
    const texture = this.textures[id];
    this.artworkSprite.texture = texture;
    const scale = ICON_SIZE / Math.max(texture.width, texture.height);
    this.artworkSprite.scale.set(scale);

    if (id === 'TROPHY') {
      this.specialText.text = 'WILD';
      this.specialText.visible = true;
    } else if (id === 'BALL') {
      this.specialText.text = 'SCATTER';
      this.specialText.visible = true;
    } else {
      this.specialText.visible = false;
    }
  }
}
