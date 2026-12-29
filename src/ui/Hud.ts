import gsap from 'gsap';
import { GameState } from '../core/StateMachine';

export interface HudConfig {
  container: HTMLElement;
  viewportElement: HTMLElement;
  initialBalance: number;
  availableBets: readonly number[];
  defaultBet: number;
  onSpinRequested: (bet: number) => void;
  onBetChanged: (bet: number) => void;
  onTurboChanged: (enabled: boolean) => void;
  onAutoplayToggled: (enabled: boolean) => void;
  onMuteToggled: () => boolean;
}

function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export class Hud {
  private readonly availableBets: readonly number[];
  private readonly onSpinRequested: (bet: number) => void;
  private readonly onBetChanged: (bet: number) => void;
  private readonly onTurboChanged: (enabled: boolean) => void;
  private readonly onAutoplayToggled: (enabled: boolean) => void;
  private readonly onMuteToggled: () => boolean;

  private betIndex: number;
  private currentState: GameState = 'IDLE';
  private turboEnabled = false;
  private autoplayEnabled = false;

  private readonly balanceDisplay = { value: 0 };
  private readonly winDisplay = { value: 0 };
  private balanceTween: gsap.core.Tween | null = null;
  private winTween: gsap.core.Tween | null = null;
  private toastTimer: gsap.core.Tween | null = null;

  private readonly barEl: HTMLElement;
  private readonly balanceValueEl: HTMLElement;
  private readonly betValueEl: HTMLElement;
  private readonly winValueEl: HTMLElement;
  private readonly winSubEl: HTMLElement;
  private readonly betDecBtn: HTMLButtonElement;
  private readonly betIncBtn: HTMLButtonElement;
  private readonly spinBtn: HTMLButtonElement;
  private readonly turboBtn: HTMLButtonElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly toastEl: HTMLElement;

  private readonly handleKeyDown: (event: KeyboardEvent) => void;

  constructor(config: HudConfig) {
    this.availableBets = config.availableBets;
    this.onSpinRequested = config.onSpinRequested;
    this.onBetChanged = config.onBetChanged;
    this.onTurboChanged = config.onTurboChanged;
    this.onAutoplayToggled = config.onAutoplayToggled;
    this.onMuteToggled = config.onMuteToggled;

    const defaultIndex = this.availableBets.indexOf(config.defaultBet);
    this.betIndex = defaultIndex >= 0 ? defaultIndex : 0;
    this.balanceDisplay.value = config.initialBalance;

    config.container.innerHTML = `
      <div class="pragmatic-hud" data-hud="bar" role="region" aria-label="Slot Controls">
        <div class="ph-left">
          <div class="ph-icon-stack">
            <button type="button" class="ph-circle-mini" data-hud="mute" aria-label="Toggle Sound">SFX</button>
            <button type="button" class="ph-circle-mini" data-hud="turbo" aria-label="Toggle Turbo">TURBO</button>
          </div>
          <div class="ph-credit-block">
            <div class="ph-row">
              <span class="ph-gold-lbl">CREDIT</span>
              <span class="ph-white-val" data-hud="balance">${formatMoney(config.initialBalance)}</span>
            </div>
            <div class="ph-row">
              <span class="ph-gold-lbl">BET</span>
              <span class="ph-white-val" data-hud="bet">${formatMoney(this.getCurrentBet())}</span>
            </div>
          </div>
        </div>

        <div class="ph-center">
          <div class="ph-win-line">
            <span class="ph-win-lbl">WIN</span>
            <span class="ph-win-val" data-hud="win">$0.00</span>
          </div>
          <div class="ph-win-sub" data-hud="win-sub">PRESS SPACE OR SPIN TO PLAY</div>
        </div>

        <div class="ph-right">
          <div class="ph-spin-cluster">
            <button type="button" class="ph-step-circle" data-hud="bet-dec" aria-label="Decrease bet">-</button>
            <button type="button" class="ph-spin-circle" data-hud="spin" aria-label="Spin">
              <span class="ph-spin-glyph">↻</span>
            </button>
            <button type="button" class="ph-step-circle" data-hud="bet-inc" aria-label="Increase bet">+</button>
          </div>
          <button type="button" class="ph-auto-pill" data-hud="auto">AUTOPLAY</button>
        </div>
      </div>
    `;

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'hud-toast';
    this.toastEl.setAttribute('role', 'alert');
    config.viewportElement.appendChild(this.toastEl);

    this.barEl = this.requireElement(config.container, '[data-hud="bar"]');
    this.balanceValueEl = this.requireElement(config.container, '[data-hud="balance"]');
    this.betValueEl = this.requireElement(config.container, '[data-hud="bet"]');
    this.winValueEl = this.requireElement(config.container, '[data-hud="win"]');
    this.winSubEl = this.requireElement(config.container, '[data-hud="win-sub"]');
    this.betDecBtn = this.requireElement<HTMLButtonElement>(config.container, '[data-hud="bet-dec"]');
    this.betIncBtn = this.requireElement<HTMLButtonElement>(config.container, '[data-hud="bet-inc"]');
    this.spinBtn = this.requireElement<HTMLButtonElement>(config.container, '[data-hud="spin"]');
    this.turboBtn = this.requireElement<HTMLButtonElement>(config.container, '[data-hud="turbo"]');
    this.autoBtn = this.requireElement<HTMLButtonElement>(config.container, '[data-hud="auto"]');
    this.muteBtn = this.requireElement<HTMLButtonElement>(config.container, '[data-hud="mute"]');

    this.betDecBtn.addEventListener('click', () => this.stepBet(-1));
    this.betIncBtn.addEventListener('click', () => this.stepBet(1));
    this.spinBtn.addEventListener('click', () => this.triggerSpin());

    this.turboBtn.addEventListener('click', () => {
      this.turboEnabled = !this.turboEnabled;
      this.turboBtn.classList.toggle('is-active', this.turboEnabled);
      this.onTurboChanged(this.turboEnabled);
    });

    this.autoBtn.addEventListener('click', () => {
      this.setAutoplay(!this.autoplayEnabled);
      this.onAutoplayToggled(this.autoplayEnabled);
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = this.onMuteToggled();
      this.muteBtn.textContent = muted ? 'MUTE' : 'SFX';
      this.muteBtn.classList.toggle('is-muted', muted);
    });

    this.handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space' && this.currentState === 'IDLE') {
        event.preventDefault();
        if (!event.repeat) {
          this.triggerSpin();
        }
      }
    };
    window.addEventListener('keydown', this.handleKeyDown);

    this.syncControls();
  }

  public getCurrentBet(): number {
    return this.availableBets[this.betIndex] ?? 10;
  }

  public isAutoplayEnabled(): boolean {
    return this.autoplayEnabled;
  }

  public setAutoplay(enabled: boolean): void {
    this.autoplayEnabled = enabled;
    this.autoBtn.classList.toggle('is-active', enabled);
    this.autoBtn.textContent = enabled ? 'STOP AUTO' : 'AUTOPLAY';
  }

  public setWinSubtext(text: string): void {
    this.winSubEl.textContent = text;
  }

  public setState(state: GameState): void {
    this.currentState = state;
    this.barEl.classList.toggle('is-hidden', state === 'BONUS' || state === 'GAMBLE');
    this.spinBtn.classList.toggle('is-spinning', state !== 'IDLE');
    this.syncControls();
  }

  public setBalance(newBalance: number, animate = true): void {
    this.balanceTween?.kill();
    if (!animate) {
      this.balanceDisplay.value = newBalance;
      this.balanceValueEl.textContent = formatMoney(newBalance);
      return;
    }

    this.balanceTween = gsap.to(this.balanceDisplay, {
      value: newBalance,
      duration: 0.45,
      ease: 'power2.out',
      onUpdate: () => {
        this.balanceValueEl.textContent = formatMoney(this.balanceDisplay.value);
      },
      onComplete: () => {
        this.balanceDisplay.value = newBalance;
        this.balanceValueEl.textContent = formatMoney(newBalance);
      },
    });
  }

  public setWin(winAmount: number, animate = true): void {
    this.winTween?.kill();
    if (!animate || winAmount === 0) {
      this.winDisplay.value = winAmount;
      this.winValueEl.textContent = formatMoney(winAmount);
      return;
    }

    this.winDisplay.value = 0;
    this.winTween = gsap.to(this.winDisplay, {
      value: winAmount,
      duration: 0.65,
      ease: 'power2.out',
      onUpdate: () => {
        this.winValueEl.textContent = formatMoney(this.winDisplay.value);
      },
      onComplete: () => {
        this.winDisplay.value = winAmount;
        this.winValueEl.textContent = formatMoney(winAmount);
      },
    });
  }

  public showToast(message: string): void {
    this.toastTimer?.kill();
    this.toastEl.textContent = message;
    this.toastEl.classList.add('is-visible');
    this.toastTimer = gsap.delayedCall(2.6, () => {
      this.toastEl.classList.remove('is-visible');
    });
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.balanceTween?.kill();
    this.winTween?.kill();
    this.toastTimer?.kill();
  }

  private triggerSpin(): void {
    if (this.currentState !== 'IDLE') {
      return;
    }
    this.onSpinRequested(this.getCurrentBet());
  }

  private stepBet(delta: number): void {
    if (this.currentState !== 'IDLE') {
      return;
    }
    const nextIndex = Math.max(0, Math.min(this.availableBets.length - 1, this.betIndex + delta));
    if (nextIndex !== this.betIndex) {
      this.betIndex = nextIndex;
      const newBet = this.getCurrentBet();
      this.betValueEl.textContent = formatMoney(newBet);
      this.onBetChanged(newBet);
      this.syncControls();
    }
  }

  private syncControls(): void {
    const isIdle = this.currentState === 'IDLE';
    this.spinBtn.disabled = !isIdle;
    this.betDecBtn.disabled = !isIdle || this.betIndex === 0;
    this.betIncBtn.disabled = !isIdle || this.betIndex >= this.availableBets.length - 1;
  }

  private requireElement<T extends HTMLElement = HTMLElement>(
    root: HTMLElement,
    selector: string,
  ): T {
    const element = root.querySelector<T>(selector);
    if (!element) {
      throw new Error(`Missing HUD element: ${selector}`);
    }
    return element;
  }
}
