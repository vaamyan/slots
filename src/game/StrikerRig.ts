import { Container, Graphics, Sprite } from 'pixi.js';
import gsap from 'gsap';
import { ArticulatedStrikerTextures } from './assets';

export class StrikerRig extends Container {
  private readonly rigRoot: Container;
  private readonly bodySprite: Sprite;
  private readonly legPivot: Container;
  private readonly legSprite: Sprite;
  private readonly bootChargeGlow: Graphics;
  private readonly hoverTween: gsap.core.Tween;
  private readonly idleLegTween: gsap.core.Tween;

  constructor(textures: ArticulatedStrikerTextures) {
    super();

    const baseScale = 375 / Math.max(1, textures.height);

    this.rigRoot = new Container();
    this.rigRoot.scale.set(baseScale);

    this.bodySprite = new Sprite(textures.body);
    this.bodySprite.anchor.set(0.5);

    const hipLocalX = textures.hipX - textures.width / 2;
    const hipLocalY = textures.hipY - textures.height / 2;

    this.legPivot = new Container();
    this.legPivot.position.set(hipLocalX, hipLocalY);

    this.legSprite = new Sprite(textures.kickLeg);
    this.legSprite.position.set(-textures.hipX, -textures.hipY);

    this.bootChargeGlow = new Graphics();
    this.bootChargeGlow
      .circle(-textures.width * 0.3, textures.height * 0.14, 120)
      .fill({ color: 0xfacc15, alpha: 0.45 });
    this.bootChargeGlow
      .circle(-textures.width * 0.3, textures.height * 0.14, 65)
      .fill({ color: 0x67e8f9, alpha: 0.72 });
    this.bootChargeGlow.alpha = 0;

    this.legPivot.addChild(this.bootChargeGlow, this.legSprite);
    this.rigRoot.addChild(this.bodySprite, this.legPivot);
    this.addChild(this.rigRoot);

    this.legPivot.rotation = -0.32;

    this.hoverTween = gsap.to(this.rigRoot, {
      y: -16,
      duration: 1.55,
      repeat: -1,
      yoyo: true,
      ease: 'sine.inOut',
    });

    this.idleLegTween = gsap.to(this.legPivot, {
      rotation: -0.18,
      duration: 1.55,
      repeat: -1,
      yoyo: true,
      ease: 'sine.inOut',
    });
  }

  public startIdleHover(): void {
    this.hoverTween.play();
    this.idleLegTween.play();
  }

  public playArticulatedKick(onBootImpact: () => void): Promise<void> {
    this.hoverTween.pause();
    this.idleLegTween.pause();
    gsap.killTweensOf([this.rigRoot, this.bodySprite, this.legPivot, this.bootChargeGlow]);

    return new Promise((resolve) => {
      const tl = gsap.timeline({
        onComplete: () => {
          this.startIdleHover();
          resolve();
        },
      });

      tl.to(this.legPivot, { rotation: -0.92, duration: 0.14, ease: 'power2.out' }, 0)
        .to(this.bodySprite, { rotation: -0.1, duration: 0.14, ease: 'power2.out' }, 0)
        .to(this.rigRoot, { y: -26, x: 18, duration: 0.14, ease: 'power2.out' }, 0)
        .to(this.bootChargeGlow, { alpha: 1, duration: 0.12 }, 0.02)

        .to(this.legPivot, { rotation: 0.36, duration: 0.085, ease: 'power4.in' }, 0.15)
        .to(this.bodySprite, { rotation: 0.12, duration: 0.085, ease: 'power3.in' }, 0.15)
        .to(this.rigRoot, { y: -8, x: -24, duration: 0.085, ease: 'power3.in' }, 0.15)
        .add(() => {
          onBootImpact();
        }, 0.23)

        .to(this.legPivot, { rotation: 0.5, duration: 0.08, ease: 'power2.out' }, 0.24)
        .to(this.bootChargeGlow, { alpha: 0, duration: 0.18 }, 0.24)

        .to(this.legPivot, { rotation: -0.32, duration: 0.18, ease: 'power2.out' }, 0.32)
        .to(this.bodySprite, { rotation: 0, duration: 0.18, ease: 'power2.out' }, 0.32)
        .to(this.rigRoot, { y: 0, x: 0, duration: 0.18, ease: 'power2.out' }, 0.32);
    });
  }

  public getBootWorldOffset(): { x: number; y: number } {
    return { x: -110, y: 52 };
  }
}
