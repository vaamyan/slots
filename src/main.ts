import './style.css';
import gsap from 'gsap';
import { Application } from 'pixi.js';
import { StateMachine } from './core/StateMachine';
import { loadGameAssets } from './game/assets';
import { SlotMachine, VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './game/SlotMachine';
import { SoundEngine } from './game/SoundEngine';
import { MockRgs } from './services/MockRgs';
import { Hud } from './ui/Hud';

function bindResponsiveViewport(viewportEl: HTMLElement): () => void {
  const applyScale = () => {
    const scale = Math.min(
      window.innerWidth / VIRTUAL_WIDTH,
      window.innerHeight / VIRTUAL_HEIGHT,
    );
    viewportEl.style.transform = `translate(-50%, -50%) scale(${scale})`;
  };

  applyScale();
  window.addEventListener('resize', applyScale);
  return () => window.removeEventListener('resize', applyScale);
}

async function bootstrap(): Promise<void> {
  const viewportEl = document.getElementById('game-viewport');
  const canvasHostEl = document.getElementById('canvas-host');
  const hudRootEl = document.getElementById('hud-root');

  if (!viewportEl || !canvasHostEl || !hudRootEl) {
    throw new Error('Required root DOM containers were not found.');
  }

  bindResponsiveViewport(viewportEl);

  const app = new Application();
  await app.init({
    width: VIRTUAL_WIDTH,
    height: VIRTUAL_HEIGHT,
    backgroundColor: 0x3b0737,
    antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });

  canvasHostEl.appendChild(app.canvas);

  const rgs = new MockRgs();
  const fsm = new StateMachine();
  const sound = new SoundEngine();
  const [initData, assets] = await Promise.all([rgs.init(), loadGameAssets()]);

  let authoritativeBalance = initData.balance;
  let hud: Hud;
  let autoSpinCall: gsap.core.Tween | null = null;

  const slotMachine = new SlotMachine(
    fsm,
    rgs,
    assets,
    sound,
    initData.initialMatrix,
    initData.defaultBet,
    {
      onSpinStarted: (cost) => {
        hud.setWin(0, false);
        hud.setWinSubtext('GOOD LUCK!');
        hud.setBalance(Math.max(0, authoritativeBalance - cost), false);
      },
      onRoundSettled: (response) => {
        authoritativeBalance = response.balance;
        hud.setBalance(response.balance, true);
        hud.setWin(response.totalWin, true);
        if (response.winLines.length > 0) {
          const top = response.winLines[0]!;
          hud.setWinSubtext(
            `${top.count}X ${top.symbol} PAYS $${response.totalWin.toFixed(2)}`,
          );
        } else {
          hud.setWinSubtext('PRESS SPACE OR SPIN TO PLAY');
        }
      },
      onBalanceSynced: (balance, winAmount) => {
        authoritativeBalance = balance;
        hud.setBalance(balance, true);
        hud.setWin(winAmount, true);
      },
      onSideBuyStriker: () => {
        autoSpinCall?.kill();
        hud.setAutoplay(false);
        void slotMachine.spin(hud.getCurrentBet(), true);
      },
      onSideBuyPenalty: () => {
        autoSpinCall?.kill();
        hud.setAutoplay(false);
        void slotMachine.buyPenaltyBonus(hud.getCurrentBet());
      },
      onSideOpenGamble: () => {
        autoSpinCall?.kill();
        hud.setAutoplay(false);
        void slotMachine.openGamble();
      },
      onError: (message) => {
        hud.setAutoplay(false);
        hud.setBalance(authoritativeBalance, false);
        hud.showToast(message);
      },
    },
  );

  app.stage.addChild(slotMachine);

  const scheduleNextAutoSpin = () => {
    autoSpinCall?.kill();
    if (!hud.isAutoplayEnabled() || !fsm.is('IDLE')) return;
    autoSpinCall = gsap.delayedCall(0.24, () => {
      if (hud.isAutoplayEnabled() && fsm.is('IDLE')) {
        void slotMachine.spin(hud.getCurrentBet(), false);
      }
    });
  };

  hud = new Hud({
    container: hudRootEl,
    viewportElement: viewportEl,
    initialBalance: initData.balance,
    availableBets: initData.availableBets,
    defaultBet: initData.defaultBet,
    onSpinRequested: (bet) => {
      autoSpinCall?.kill();
      void slotMachine.spin(bet, false);
    },
    onBetChanged: (bet) => {
      slotMachine.updateBetPrices(bet);
    },
    onTurboChanged: (enabled) => {
      slotMachine.setTurbo(enabled);
    },
    onAutoplayToggled: (enabled) => {
      if (enabled) {
        sound.unlock();
        scheduleNextAutoSpin();
      } else {
        autoSpinCall?.kill();
      }
    },
    onMuteToggled: () => sound.toggleMute(),
  });

  slotMachine.syncSidePanelState(true, 0);

  fsm.subscribe((nextState) => {
    hud.setState(nextState);
    slotMachine.syncSidePanelState(nextState === 'IDLE', rgs.getGamblePot());
    if (nextState === 'IDLE' && hud.isAutoplayEnabled()) {
      scheduleNextAutoSpin();
    }
  });
}

void bootstrap();
