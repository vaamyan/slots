interface SpinLoopNodes {
  rumbleSource: AudioBufferSourceNode;
  rumbleGain: GainNode;
  whirSource: AudioBufferSourceNode;
  whirGain: GainNode;
  tickTimer: number;
  tickCount: number;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private driveCurve: Float32Array<ArrayBuffer> | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private applauseBuffer: AudioBuffer | null = null;
  private spinLoop: SpinLoopNodes | null = null;
  private activeSpinningReels = 0;
  private muted = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.initAudioGraph(this.ctx);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopReelSpinLoop();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.92, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  }

  public playSpinStart(): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    this.playNoiseBurst(ctx, now, 0.028, 2900, 3.2, 0.24, -0.35, false);
    this.playMetallicPing(ctx, now, 1680, 2610, 0.06, 0.11, -0.35);

    const ratchetOffsets = [0.026, 0.054, 0.083, 0.112, 0.142, 0.172];
    ratchetOffsets.forEach((offset, idx) => {
      const t = now + offset;
      const toothFreq = 1450 + idx * 230;
      this.playNoiseBurst(ctx, t, 0.016, toothFreq, 4.4, 0.18 + idx * 0.014, -0.2 + idx * 0.07, false);

      const clink = ctx.createOscillator();
      const clinkGain = ctx.createGain();
      clink.type = 'triangle';
      clink.frequency.setValueAtTime(520 + idx * 68, t);
      clink.frequency.exponentialRampToValueAtTime(290 + idx * 32, t + 0.022);
      clinkGain.gain.setValueAtTime(0.12, t);
      clinkGain.gain.exponentialRampToValueAtTime(0.001, t + 0.025);
      clink.connect(clinkGain).connect(this.masterGain!);
      clink.start(t);
      clink.stop(t + 0.028);
    });

    const springOsc = ctx.createOscillator();
    const springFilter = ctx.createBiquadFilter();
    const springGain = ctx.createGain();
    springOsc.type = 'sawtooth';
    springOsc.frequency.setValueAtTime(165, now + 0.02);
    springOsc.frequency.exponentialRampToValueAtTime(340, now + 0.18);
    springFilter.type = 'bandpass';
    springFilter.frequency.setValueAtTime(780, now + 0.02);
    springFilter.Q.value = 3.2;
    springGain.gain.setValueAtTime(0.001, now + 0.02);
    springGain.gain.linearRampToValueAtTime(0.075, now + 0.14);
    springGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    springOsc.connect(springFilter).connect(springGain).connect(this.masterGain);
    springOsc.start(now + 0.02);
    springOsc.stop(now + 0.22);

    const releaseTime = now + 0.195;
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(132, releaseTime);
    thud.frequency.exponentialRampToValueAtTime(38, releaseTime + 0.11);
    thudGain.gain.setValueAtTime(0.36, releaseTime);
    thudGain.gain.exponentialRampToValueAtTime(0.001, releaseTime + 0.12);
    thud.connect(thudGain).connect(this.masterGain);
    thud.start(releaseTime);
    thud.stop(releaseTime + 0.13);

    this.playNoiseBurst(ctx, releaseTime, 0.048, 620, 1.8, 0.28, 0, true);
    this.playMetallicPing(ctx, releaseTime + 0.01, 410, 980, 0.085, 0.09, 0.15);
  }

  public startReelSpinLoop(turbo = false): void {
    this.stopReelSpinLoop();
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain || !this.pinkNoiseBuffer) return;

    const now = ctx.currentTime;
    this.activeSpinningReels = 5;

    const rumbleSource = ctx.createBufferSource();
    rumbleSource.buffer = this.pinkNoiseBuffer;
    rumbleSource.loop = true;

    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'bandpass';
    rumbleFilter.frequency.setValueAtTime(turbo ? 380 : 280, now);
    rumbleFilter.Q.value = 1.6;

    const rumbleGain = ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.001, now);
    rumbleGain.gain.linearRampToValueAtTime(0.11, now + 0.12);

    rumbleSource.connect(rumbleFilter).connect(rumbleGain).connect(this.masterGain);
    rumbleSource.start(now);

    const whirSource = ctx.createBufferSource();
    whirSource.buffer = this.pinkNoiseBuffer;
    whirSource.loop = true;
    whirSource.playbackRate.value = turbo ? 1.35 : 1.05;

    const whirFilter = ctx.createBiquadFilter();
    whirFilter.type = 'bandpass';
    whirFilter.frequency.setValueAtTime(turbo ? 1320 : 1020, now);
    whirFilter.Q.value = 2.8;

    const whirGain = ctx.createGain();
    whirGain.gain.setValueAtTime(0.001, now);
    whirGain.gain.linearRampToValueAtTime(0.042, now + 0.14);

    whirSource.connect(whirFilter).connect(whirGain).connect(this.masterGain);
    whirSource.start(now);

    const tickMs = turbo ? 38 : 56;
    const loopState: SpinLoopNodes = {
      rumbleSource,
      rumbleGain,
      whirSource,
      whirGain,
      tickTimer: 0,
      tickCount: 0,
    };

    const emitMechanicalTick = () => {
      if (this.muted || !this.ctx || !this.masterGain || this.activeSpinningReels <= 0) {
        return;
      }
      const t = this.ctx.currentTime;
      const ratio = this.activeSpinningReels / 5;
      const step = loopState.tickCount;
      loopState.tickCount += 1;

      const pan = ((step % 5) - 2) * 0.18;
      const freq = 1750 + (step % 4) * 210 + (Math.random() - 0.5) * 140;
      this.playNoiseBurst(this.ctx, t, 0.011, freq, 4.8, 0.115 * (0.45 + ratio * 0.55), pan, false);

      const knock = this.ctx.createOscillator();
      const knockGain = this.ctx.createGain();
      knock.type = 'triangle';
      knock.frequency.setValueAtTime(340 + (step % 3) * 42, t);
      knock.frequency.exponentialRampToValueAtTime(145, t + 0.014);
      knockGain.gain.setValueAtTime(0.068 * (0.45 + ratio * 0.55), t);
      knockGain.gain.exponentialRampToValueAtTime(0.001, t + 0.016);
      knock.connect(knockGain).connect(this.masterGain);
      knock.start(t);
      knock.stop(t + 0.018);
    };

    emitMechanicalTick();
    loopState.tickTimer = window.setInterval(emitMechanicalTick, tickMs);
    this.spinLoop = loopState;
  }

  public setActiveSpinningReels(remaining: number): void {
    this.activeSpinningReels = Math.max(0, Math.min(5, remaining));
    if (!this.spinLoop || !this.ctx) return;

    if (this.activeSpinningReels === 0) {
      this.stopReelSpinLoop();
      return;
    }

    const now = this.ctx.currentTime;
    const scale = 0.25 + (this.activeSpinningReels / 5) * 0.75;
    this.spinLoop.rumbleGain.gain.setTargetAtTime(0.11 * scale, now, 0.04);
    this.spinLoop.whirGain.gain.setTargetAtTime(0.042 * scale, now, 0.04);
  }

  public stopReelSpinLoop(): void {
    this.activeSpinningReels = 0;
    const loop = this.spinLoop;
    if (!loop) return;
    this.spinLoop = null;
    window.clearInterval(loop.tickTimer);

    if (this.ctx) {
      const now = this.ctx.currentTime;
      loop.rumbleGain.gain.cancelScheduledValues(now);
      loop.rumbleGain.gain.setTargetAtTime(0.0001, now, 0.03);
      loop.whirGain.gain.cancelScheduledValues(now);
      loop.whirGain.gain.setTargetAtTime(0.0001, now, 0.03);
      const stopAt = now + 0.12;
      try {
        loop.rumbleSource.stop(stopAt);
        loop.whirSource.stop(stopAt);
      } catch {
        return;
      }
    }
  }

  public playReelStop(colIndex: number): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const pan = (colIndex - 2) * 0.26;
    const panner = this.createPanner(ctx, pan);
    panner.connect(this.masterGain);

    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(118 + colIndex * 6, now);
    thud.frequency.exponentialRampToValueAtTime(36, now + 0.095);
    thudGain.gain.setValueAtTime(0.42, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.105);
    thud.connect(thudGain).connect(panner);
    thud.start(now);
    thud.stop(now + 0.115);

    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(245 + colIndex * 18, now);
    body.frequency.exponentialRampToValueAtTime(84, now + 0.048);
    bodyGain.gain.setValueAtTime(0.24, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    body.connect(bodyGain).connect(panner);
    body.start(now);
    body.stop(now + 0.06);

    this.playNoiseBurst(ctx, now, 0.026, 460, 1.8, 0.26, pan, false);
    this.playNoiseBurst(ctx, now + 0.004, 0.017, 2350 + colIndex * 185, 3.6, 0.24, pan, true);

    const accentScale = [523.25, 587.33, 659.25, 783.99, 880];
    const chimeFreq = accentScale[colIndex] ?? 659.25;
    this.playMetallicPing(ctx, now + 0.006, chimeFreq, chimeFreq * 2.41, 0.085, 0.052, pan);
  }

  public playSpecialLand(isBonus: boolean, count: number): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const base = isBonus ? 659.25 : 783.99;
    const freq = base * Math.pow(1.16, Math.min(count, 4));
    this.playCasinoBell(ctx, now, freq, 0.42, 0.22, 0);
    this.playCasinoBell(ctx, now + 0.06, freq * 1.5, 0.36, 0.16, 0.18);

    if (isBonus && count >= 2) {
      this.playCrowdSwell(ctx, now, 0.85, 0.22, true);
    }
  }

  public playBonusTease(): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.playCrowdSwell(ctx, now, 0.72, 0.24, true);

    const riser = ctx.createOscillator();
    const riserFilter = ctx.createBiquadFilter();
    const riserGain = ctx.createGain();
    riser.type = 'sawtooth';
    riser.frequency.setValueAtTime(220, now);
    riser.frequency.exponentialRampToValueAtTime(880, now + 0.56);
    riserFilter.type = 'lowpass';
    riserFilter.frequency.setValueAtTime(1600, now);
    riserGain.gain.setValueAtTime(0.001, now);
    riserGain.gain.linearRampToValueAtTime(0.11, now + 0.14);
    riserGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    riser.connect(riserFilter).connect(riserGain).connect(this.masterGain);
    riser.start(now);
    riser.stop(now + 0.6);

    [0, 0.18, 0.36].forEach((offset) => {
      const beat = ctx.createOscillator();
      const beatGain = ctx.createGain();
      beat.type = 'sine';
      beat.frequency.setValueAtTime(98, now + offset);
      beat.frequency.exponentialRampToValueAtTime(40, now + offset + 0.13);
      beatGain.gain.setValueAtTime(0.32, now + offset);
      beatGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);
      beat.connect(beatGain).connect(this.masterGain!);
      beat.start(now + offset);
      beat.stop(now + offset + 0.15);
    });
  }

  public playKickImpact(kickIndex: number): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    const punch = ctx.createOscillator();
    const punchGain = ctx.createGain();
    const shaper = this.createOverdrive(ctx);
    punch.type = 'sine';
    punch.frequency.setValueAtTime(195, now);
    punch.frequency.exponentialRampToValueAtTime(30, now + 0.16);
    punchGain.gain.setValueAtTime(0.68, now);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    punch.connect(shaper).connect(punchGain).connect(this.masterGain);
    punch.start(now);
    punch.stop(now + 0.19);

    this.playNoiseBurst(ctx, now, 0.055, 290, 1.0, 0.56, 0.25, true);
    this.playNoiseBurst(ctx, now + 0.005, 0.042, 1350 + kickIndex * 140, 1.8, 0.32, 0.2, true);
  }

  public playTileStrikeExplosion(kickIndex: number, hasMultiplier: boolean): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const pan = ((kickIndex % 4) - 1.5) * 0.24;
    const panner = this.createPanner(ctx, pan);
    panner.connect(this.masterGain);

    const crackOffsets = [0, 0.014, 0.031];
    crackOffsets.forEach((offset, idx) => {
      if (!this.whiteNoiseBuffer) return;
      const t = now + offset;
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = this.whiteNoiseBuffer;

      const crackFilter = ctx.createBiquadFilter();
      crackFilter.type = 'bandpass';
      crackFilter.frequency.setValueAtTime(2100 - idx * 380 + kickIndex * 120, t);
      crackFilter.Q.value = 1.4;

      const crackDrive = this.createOverdrive(ctx);
      const crackGain = ctx.createGain();
      const peak = idx === 0 ? 0.85 : 0.52;
      crackGain.gain.setValueAtTime(peak, t);
      crackGain.gain.exponentialRampToValueAtTime(0.001, t + (idx === 0 ? 0.048 : 0.032));

      crackSrc.connect(crackFilter).connect(crackDrive).connect(crackGain).connect(panner);
      if (this.reverbSend) {
        const wet = ctx.createGain();
        wet.gain.value = 0.48;
        crackGain.connect(wet).connect(this.reverbSend);
      }
      crackSrc.start(t, Math.random() * 1.2, 0.06);
    });

    if (this.pinkNoiseBuffer) {
      const ripSrc = ctx.createBufferSource();
      ripSrc.buffer = this.pinkNoiseBuffer;

      const ripFilter = ctx.createBiquadFilter();
      ripFilter.type = 'bandpass';
      ripFilter.frequency.setValueAtTime(1450, now + 0.006);
      ripFilter.frequency.exponentialRampToValueAtTime(520, now + 0.19);
      ripFilter.Q.value = 1.9;

      const ripMod = ctx.createOscillator();
      const ripModDepth = ctx.createGain();
      ripMod.type = 'square';
      ripMod.frequency.setValueAtTime(72, now + 0.006);
      ripMod.frequency.exponentialRampToValueAtTime(38, now + 0.19);
      ripModDepth.gain.value = 0.34;

      const ripGain = ctx.createGain();
      ripGain.gain.setValueAtTime(0.54, now + 0.006);
      ripGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

      ripMod.connect(ripModDepth).connect(ripGain.gain);
      ripSrc.connect(ripFilter).connect(this.createOverdrive(ctx)).connect(ripGain).connect(panner);
      ripMod.start(now + 0.006);
      ripMod.stop(now + 0.22);
      ripSrc.start(now + 0.006, Math.random() * 1.4, 0.24);
    }

    const thunderSub = ctx.createOscillator();
    const thunderDrive = this.createOverdrive(ctx);
    const thunderSubGain = ctx.createGain();
    thunderSub.type = 'sine';
    thunderSub.frequency.setValueAtTime(140, now + 0.008);
    thunderSub.frequency.exponentialRampToValueAtTime(22, now + 0.42);
    thunderSubGain.gain.setValueAtTime(0.82, now + 0.008);
    thunderSubGain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    thunderSub.connect(thunderDrive).connect(thunderSubGain).connect(panner);
    thunderSub.start(now + 0.008);
    thunderSub.stop(now + 0.48);

    if (this.pinkNoiseBuffer) {
      const rumbleSrc = ctx.createBufferSource();
      rumbleSrc.buffer = this.pinkNoiseBuffer;

      const rumbleFilter = ctx.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.setValueAtTime(1250, now + 0.012);
      rumbleFilter.frequency.exponentialRampToValueAtTime(135, now + 0.56);

      const rumbleDrive = this.createOverdrive(ctx);
      const rumbleGain = ctx.createGain();
      rumbleGain.gain.setValueAtTime(0.68, now + 0.012);
      rumbleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);

      rumbleSrc.connect(rumbleFilter).connect(rumbleDrive).connect(rumbleGain).connect(panner);
      if (this.reverbSend) {
        const wet = ctx.createGain();
        wet.gain.value = 0.72;
        rumbleGain.connect(wet).connect(this.reverbSend);
      }
      rumbleSrc.start(now + 0.012, Math.random() * 1.1, 0.62);
    }

    const chordRoots = [261.63, 293.66, 329.63, 392.0];
    const root = chordRoots[kickIndex % chordRoots.length] ?? 261.63;
    const hitNotes = hasMultiplier
      ? [root, root * 1.5, root * 2, root * 2.5]
      : [root, root * 1.5, root * 2];
    this.playBrassChord(ctx, now + 0.025, hitNotes, 0.34, hasMultiplier ? 0.24 : 0.19);
  }

  public playCoinTick(step = 0): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const pan = ((step % 5) - 2) * 0.22;
    const base = 2280 + (step % 8) * 115 + (Math.random() - 0.5) * 60;
    this.playMetallicPing(ctx, now, base, base * 2.47, 0.075, 0.11, pan);
    this.playNoiseBurst(ctx, now, 0.008, 6200, 2.5, 0.065, pan, false);
  }

  public playCoinFlip(): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.playMetallicPing(ctx, now, 3150, 5240, 0.24, 0.18, 0);
    for (let i = 0; i < 6; i++) {
      const t = now + 0.05 + i * 0.072;
      const pan = (i % 2 === 0 ? -1 : 1) * 0.25;
      this.playMetallicPing(ctx, t, 2400 + i * 160, 4100 + i * 180, 0.055, 0.095, pan);
    }
  }

  public playWinFanfare(bigWin: boolean): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.playStadiumGoalApplause(ctx, now, bigWin ? 'big' : 'normal');

    if (bigWin) {
      this.playBrassChord(ctx, now + 0.02, [261.63, 392.0, 523.25, 659.25, 783.99], 1.45, 0.18);
      this.playBrassChord(ctx, now + 0.42, [293.66, 440.0, 587.33, 739.99, 880.0], 0.42, 0.15);
      this.playBrassChord(ctx, now + 0.72, [261.63, 392.0, 523.25, 659.25, 1046.5], 1.7, 0.2);

      for (let i = 0; i < 7; i++) {
        this.playCasinoBell(
          ctx,
          now + 0.06 + i * 0.13,
          i % 2 === 0 ? 1567.98 : 1318.51,
          0.24,
          0.14,
          (i % 2 === 0 ? -0.35 : 0.35),
        );
      }

      for (let i = 0; i < 14; i++) {
        const coinTime = now + 0.14 + i * 0.075 + Math.random() * 0.02;
        const coinPan = (Math.random() - 0.5) * 1.1;
        const coinFreq = 2400 + Math.random() * 1100;
        this.playMetallicPing(ctx, coinTime, coinFreq, coinFreq * 2.43, 0.09, 0.11, coinPan);
      }
    } else {
      const melody = [523.25, 659.25, 783.99, 1046.5];
      melody.forEach((freq, idx) => {
        const t = now + idx * 0.068;
        this.playCasinoBell(ctx, t, freq, 0.34, 0.16, (idx - 1.5) * 0.2);
      });
      this.playBrassChord(ctx, now + 0.04, [261.63, 392.0, 523.25, 659.25], 0.65, 0.11);

      for (let i = 0; i < 6; i++) {
        const coinTime = now + 0.12 + i * 0.07;
        const coinPan = ((i % 3) - 1) * 0.35;
        const coinFreq = 2550 + i * 140;
        this.playMetallicPing(ctx, coinTime, coinFreq, coinFreq * 2.45, 0.075, 0.09, coinPan);
      }
    }
  }

  public playPenaltyGoal(): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.095, 3800, 2.4, 0.42, 0, true);
    this.playStadiumGoalApplause(ctx, now, 'goal');
    this.playBrassChord(ctx, now + 0.03, [261.63, 392.0, 523.25, 659.25, 1046.5], 1.9, 0.21);

    for (let i = 0; i < 6; i++) {
      this.playCasinoBell(ctx, now + 0.08 + i * 0.12, i % 2 === 0 ? 1567.98 : 2093.0, 0.3, 0.14, (i % 2 === 0 ? -0.3 : 0.3));
    }
  }

  public playPenaltySave(): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.playNoiseBurst(ctx, now, 0.055, 880, 1.5, 0.34, 0, true);
    this.playCrowdSwell(ctx, now + 0.04, 1.15, 0.32, false);

    const low = ctx.createOscillator();
    const lowGain = ctx.createGain();
    low.type = 'sawtooth';
    low.frequency.setValueAtTime(220, now + 0.02);
    low.frequency.exponentialRampToValueAtTime(86, now + 0.36);

    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = 'lowpass';
    lowFilter.frequency.setValueAtTime(720, now + 0.02);

    lowGain.gain.setValueAtTime(0.11, now + 0.02);
    lowGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    low.connect(lowFilter).connect(lowGain).connect(this.masterGain);
    low.start(now + 0.02);
    low.stop(now + 0.4);
  }

  private playStadiumGoalApplause(
    ctx: AudioContext,
    now: number,
    intensity: 'normal' | 'big' | 'goal',
  ): void {
    if (!this.masterGain || !this.applauseBuffer) return;

    const duration = intensity === 'normal' ? 1.85 : intensity === 'big' ? 2.9 : 3.25;
    const clapLevel = intensity === 'normal' ? 0.62 : intensity === 'big' ? 0.92 : 1.0;
    const roarLevel = intensity === 'normal' ? 0.34 : intensity === 'big' ? 0.56 : 0.66;

    const applauseSrc = ctx.createBufferSource();
    applauseSrc.buffer = this.applauseBuffer;
    applauseSrc.playbackRate.value = 0.96 + Math.random() * 0.08;

    const applauseFilter = ctx.createBiquadFilter();
    applauseFilter.type = 'highpass';
    applauseFilter.frequency.setValueAtTime(420, now);

    const applauseGain = ctx.createGain();
    applauseGain.gain.setValueAtTime(0.001, now);
    applauseGain.gain.linearRampToValueAtTime(clapLevel, now + 0.12);
    applauseGain.gain.setValueAtTime(clapLevel * 0.94, now + duration * 0.55);
    applauseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    applauseSrc.connect(applauseFilter).connect(applauseGain);
    applauseGain.connect(this.masterGain);
    if (this.reverbSend) {
      const wet = ctx.createGain();
      wet.gain.value = 0.48;
      applauseGain.connect(wet).connect(this.reverbSend);
    }

    const offset = Math.random() * 0.14;
    applauseSrc.start(now, offset, duration + 0.1);

    this.playCrowdSwell(ctx, now, duration, roarLevel, true);
  }

  private playCrowdSwell(
    ctx: AudioContext,
    now: number,
    duration: number,
    level: number,
    cheering: boolean,
  ): void {
    if (!this.masterGain || !this.pinkNoiseBuffer) return;

    const source = ctx.createBufferSource();
    source.buffer = this.pinkNoiseBuffer;
    source.loop = true;

    const formantSpecs = cheering
      ? [
          { start: 460, peak: 690, end: 520, q: 3.1, gain: 0.72, pan: -0.35 },
          { start: 1080, peak: 1520, end: 1180, q: 3.4, gain: 0.65, pan: 0.35 },
          { start: 2300, peak: 2780, end: 2100, q: 2.3, gain: 0.42, pan: 0 },
        ]
      : [
          { start: 640, peak: 490, end: 310, q: 3.6, gain: 0.75, pan: -0.25 },
          { start: 1380, peak: 1020, end: 760, q: 3.8, gain: 0.52, pan: 0.25 },
        ];

    const masterEnv = ctx.createGain();
    masterEnv.gain.setValueAtTime(0.001, now);
    masterEnv.gain.linearRampToValueAtTime(level, now + (cheering ? 0.16 : 0.12));
    masterEnv.gain.setValueAtTime(level * 0.88, now + duration * 0.48);
    masterEnv.gain.exponentialRampToValueAtTime(0.001, now + duration);

    for (const spec of formantSpecs) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = spec.q;
      filter.frequency.setValueAtTime(spec.start, now);
      filter.frequency.exponentialRampToValueAtTime(spec.peak, now + duration * 0.28);
      filter.frequency.exponentialRampToValueAtTime(spec.end, now + duration);

      const bandGain = ctx.createGain();
      bandGain.gain.value = spec.gain;

      const panner = this.createPanner(ctx, spec.pan);
      source.connect(filter).connect(bandGain).connect(panner).connect(masterEnv);
    }

    masterEnv.connect(this.masterGain);
    if (this.reverbSend) {
      const wet = ctx.createGain();
      wet.gain.value = 0.62;
      masterEnv.connect(wet).connect(this.reverbSend);
    }

    source.start(now, Math.random() * 1.1);
    source.stop(now + duration + 0.08);
  }

  private playBrassChord(
    ctx: AudioContext,
    now: number,
    freqs: readonly number[],
    duration: number,
    level: number,
  ): void {
    if (!this.masterGain) return;

    const chordGain = ctx.createGain();
    chordGain.gain.setValueAtTime(0.001, now);
    chordGain.gain.linearRampToValueAtTime(level, now + 0.055);
    chordGain.gain.setValueAtTime(level * 0.82, now + duration * 0.55);
    chordGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(2800, now + 0.12);
    filter.frequency.exponentialRampToValueAtTime(1450, now + duration);

    filter.connect(chordGain).connect(this.masterGain);
    if (this.reverbSend) {
      const wet = ctx.createGain();
      wet.gain.value = 0.55;
      chordGain.connect(wet).connect(this.reverbSend);
    }

    const perVoice = 1 / Math.max(1, freqs.length);
    freqs.forEach((freq, idx) => {
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const voiceGain = ctx.createGain();
      oscA.type = 'sawtooth';
      oscB.type = 'sawtooth';
      oscA.frequency.setValueAtTime(freq, now);
      oscB.frequency.setValueAtTime(freq * 1.0045, now);
      voiceGain.gain.value = perVoice * 0.55;

      const panner = this.createPanner(ctx, ((idx % 2 === 0 ? -1 : 1) * (0.12 + idx * 0.06)));
      oscA.connect(voiceGain);
      oscB.connect(voiceGain);
      voiceGain.connect(panner).connect(filter);
      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + duration + 0.04);
      oscB.stop(now + duration + 0.04);
    });
  }

  private playCasinoBell(
    ctx: AudioContext,
    now: number,
    freq: number,
    duration: number,
    level: number,
    pan: number,
  ): void {
    if (!this.masterGain) return;

    const partials = [
      { ratio: 1, amp: 0.65, decay: duration },
      { ratio: 2.0, amp: 0.25, decay: duration * 0.72 },
      { ratio: 2.756, amp: 0.18, decay: duration * 0.52 },
      { ratio: 4.12, amp: 0.1, decay: duration * 0.34 },
    ];

    const out = this.createPanner(ctx, pan);
    out.connect(this.masterGain);
    if (this.reverbSend) {
      const wet = ctx.createGain();
      wet.gain.value = 0.42;
      out.connect(wet).connect(this.reverbSend);
    }

    for (const part of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * part.ratio, now);
      gain.gain.setValueAtTime(level * part.amp, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + part.decay);
      osc.connect(gain).connect(out);
      osc.start(now);
      osc.stop(now + part.decay + 0.02);
    }
  }

  private playMetallicPing(
    ctx: AudioContext,
    now: number,
    freqA: number,
    freqB: number,
    duration: number,
    level: number,
    pan: number,
  ): void {
    if (!this.masterGain) return;

    const out = this.createPanner(ctx, pan);
    out.connect(this.masterGain);

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const gain = ctx.createGain();
    oscA.type = 'sine';
    oscB.type = 'triangle';
    oscA.frequency.setValueAtTime(freqA, now);
    oscB.frequency.setValueAtTime(freqB, now);

    gain.gain.setValueAtTime(level, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    oscA.connect(gain);
    oscB.connect(gain);
    gain.connect(out);
    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + duration + 0.015);
    oscB.stop(now + duration + 0.015);
  }

  private playNoiseBurst(
    ctx: AudioContext,
    now: number,
    duration: number,
    centerFreq: number,
    q: number,
    level: number,
    pan: number,
    sendReverb: boolean,
  ): void {
    if (!this.masterGain || !this.whiteNoiseBuffer) return;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, now);
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    const panner = this.createPanner(ctx, pan);
    src.connect(filter).connect(gain).connect(panner).connect(this.masterGain);

    if (sendReverb && this.reverbSend) {
      const wet = ctx.createGain();
      wet.gain.value = 0.25;
      panner.connect(wet).connect(this.reverbSend);
    }

    const startOffset = Math.random() * Math.max(0.01, this.whiteNoiseBuffer.duration - duration - 0.05);
    src.start(now, startOffset, duration + 0.02);
  }

  private createOverdrive(ctx: AudioContext): WaveShaperNode {
    const shaper = ctx.createWaveShaper();
    if (this.driveCurve) {
      shaper.curve = this.driveCurve;
    }
    shaper.oversample = '2x';
    return shaper;
  }

  private createDriveCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 1024;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  private createPanner(ctx: AudioContext, pan: number): AudioNode {
    if (typeof ctx.createStereoPanner === 'function') {
      const node = ctx.createStereoPanner();
      node.pan.value = Math.max(-1, Math.min(1, pan));
      return node;
    }
    return ctx.createGain();
  }

  private initAudioGraph(ctx: AudioContext): void {
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.92;
    master.connect(compressor).connect(ctx.destination);
    this.masterGain = master;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.createStadiumImpulse(ctx);

    const wetHighpass = ctx.createBiquadFilter();
    wetHighpass.type = 'highpass';
    wetHighpass.frequency.value = 170;

    const wetLowpass = ctx.createBiquadFilter();
    wetLowpass.type = 'lowpass';
    wetLowpass.frequency.value = 3400;

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0.72;
    reverbSend.connect(convolver).connect(wetHighpass).connect(wetLowpass).connect(master);
    this.reverbSend = reverbSend;

    this.driveCurve = this.createDriveCurve(52);
    this.whiteNoiseBuffer = this.createWhiteNoiseBuffer(ctx, 2.0);
    this.pinkNoiseBuffer = this.createPinkNoiseBuffer(ctx, 3.2);
    this.applauseBuffer = this.createApplauseBuffer(ctx, 3.4);
  }

  private createStadiumImpulse(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * 1.5);
    const buffer = ctx.createBuffer(2, length, sampleRate);
    const preDelay = Math.floor(sampleRate * 0.014);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let prev = 0;
      for (let i = preDelay; i < length; i++) {
        const progress = (i - preDelay) / (length - preDelay);
        const decay = Math.pow(1 - progress, 2.55);
        const raw = (Math.random() * 2 - 1) * decay;
        prev = prev * 0.62 + raw * 0.38;
        data[i] = prev * 0.75;
      }

      const earlyMs = ch === 0 ? [0.019, 0.034, 0.052, 0.071] : [0.023, 0.039, 0.058, 0.079];
      earlyMs.forEach((sec, idx) => {
        const pos = Math.floor(sec * sampleRate);
        if (pos < length) {
          data[pos] = (data[pos] ?? 0) + (0.42 - idx * 0.07) * (idx % 2 === 0 ? 1 : -1);
        }
      });
    }

    return buffer;
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return buffer;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
        data[i] = pink;
      }
    }
    return buffer;
  }

  private createApplauseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * durationSec);
    const buffer = ctx.createBuffer(2, length, sr);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);

    const totalClaps = 820;
    for (let c = 0; c < totalClaps; c++) {
      const u = Math.random();
      const timeSec =
        u < 0.18
          ? Math.random() * 0.35
          : u < 0.82
            ? 0.15 + Math.random() * (durationSec - 0.85)
            : durationSec - 0.9 + Math.random() * 0.78;

      const startSample = Math.floor(Math.max(0, Math.min(durationSec - 0.06, timeSec)) * sr);
      const clapLen = Math.floor((0.011 + Math.random() * 0.019) * sr);
      const centerHz = 880 + Math.random() * 1850;
      const omega = (2 * Math.PI * centerHz) / sr;
      const r = 0.86 + Math.random() * 0.08;
      const a1 = -2 * r * Math.cos(omega);
      const a2 = r * r;

      const pan = Math.random() * 2 - 1;
      const angle = ((pan + 1) * Math.PI) / 4;
      const gainL = Math.cos(angle);
      const gainR = Math.sin(angle);

      const rhythmicBoost = 0.78 + 0.28 * Math.max(0, Math.sin(timeSec * Math.PI * 6.4));
      const amp = (0.18 + Math.random() * 0.32) * rhythmicBoost;

      let y1 = 0;
      let y2 = 0;
      const doubleSlapOffset = Math.floor((0.002 + Math.random() * 0.004) * sr);

      for (let i = 0; i < clapLen; i++) {
        const idx = startSample + i;
        if (idx >= length) break;

        const env = Math.exp((-i / clapLen) * 4.4);
        const burst = (Math.random() * 2 - 1) * env;
        const secondHit =
          i >= doubleSlapOffset && i < doubleSlapOffset + 45
            ? (Math.random() * 2 - 1) * 0.55
            : 0;
        const x = burst + secondHit;
        const y = x * 0.24 - a1 * y1 - a2 * y2;
        y2 = y1;
        y1 = y;

        left[idx] = (left[idx] ?? 0) + y * amp * gainL;
        right[idx] = (right[idx] ?? 0) + y * amp * gainR;
      }
    }

    let peak = 0.0001;
    for (let i = 0; i < length; i++) {
      const aL = Math.abs(left[i] ?? 0);
      const aR = Math.abs(right[i] ?? 0);
      if (aL > peak) peak = aL;
      if (aR > peak) peak = aR;
    }

    const norm = 0.86 / peak;
    for (let i = 0; i < length; i++) {
      left[i] = (left[i] ?? 0) * norm;
      right[i] = (right[i] ?? 0) * norm;
    }

    return buffer;
  }

  private readyCtx(): AudioContext | null {
    if (this.muted) return null;
    this.unlock();
    return this.ctx;
  }
}
