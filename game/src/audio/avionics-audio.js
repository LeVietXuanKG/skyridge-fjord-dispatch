// Procedural Web Audio API soundscape: twin turboprop synth, airflow rush, stall horn,
// GPWS sink-rate cue, target gate chime, and touchdown tire chirp (zero external audio files).

import { clamp } from '../math/vec3.js';

export class AvionicsAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.started = false;
    this.lastBeep = 0;
  }

  unlock() {
    if (this.started || !this.enabled) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();

    // Master output gain
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.24;
    this.master.connect(this.ctx.destination);

    // Twin-turboprop low-frequency propeller pulse
    this.propOsc = this.ctx.createOscillator();
    this.propOsc.type = 'sawtooth';
    this.propOsc.frequency.value = 72;
    this.propFilter = this.ctx.createBiquadFilter();
    this.propFilter.type = 'lowpass';
    this.propFilter.frequency.value = 210;
    this.propGain = this.ctx.createGain();
    this.propGain.gain.value = 0.0;
    this.propOsc.connect(this.propFilter).connect(this.propGain).connect(this.master);
    this.propOsc.start();

    // High turbine hum
    this.turbOsc = this.ctx.createOscillator();
    this.turbOsc.type = 'triangle';
    this.turbOsc.frequency.value = 320;
    this.turbGain = this.ctx.createGain();
    this.turbGain.gain.value = 0.0;
    this.turbOsc.connect(this.turbGain).connect(this.master);
    this.turbOsc.start();

    // Filtered airflow noise buffer
    const bufLen = this.ctx.sampleRate * 2;
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) ch[i] = Math.random() * 2 - 1;
    this.windSrc = this.ctx.createBufferSource();
    this.windSrc.buffer = noiseBuf;
    this.windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 540;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.0;
    this.windSrc.connect(this.windFilter).connect(this.windGain).connect(this.master);
    this.windSrc.start();

    this.started = true;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? 0.24 : 0.0, this.ctx.currentTime, 0.06);
    }
    return this.enabled;
  }

  update(physics, active) {
    if (!this.started || !this.ctx) return;
    if (this.ctx.state === 'suspended' && this.enabled) {
      this.ctx.resume().catch(() => {});
    }
    const now = this.ctx.currentTime;
    if (!active || !this.enabled || physics.crashed) {
      this.propGain.gain.setTargetAtTime(0, now, 0.12);
      this.turbGain.gain.setTargetAtTime(0, now, 0.12);
      this.windGain.gain.setTargetAtTime(0, now, 0.12);
      return;
    }

    const rpm = physics.fuel > 0 ? physics.throttle : 0;
    const speedNorm = clamp(physics.telemetry.iasKt / 180, 0, 1.2);
    this.propOsc.frequency.setTargetAtTime(54 + rpm * 68 + speedNorm * 14, now, 0.08);
    this.propFilter.frequency.setTargetAtTime(160 + rpm * 260, now, 0.08);
    this.propGain.gain.setTargetAtTime(0.08 + rpm * 0.20, now, 0.08);

    this.turbOsc.frequency.setTargetAtTime(260 + rpm * 340, now, 0.1);
    this.turbGain.gain.setTargetAtTime(0.015 + rpm * 0.045, now, 0.1);

    this.windFilter.frequency.setTargetAtTime(340 + speedNorm * 720, now, 0.1);
    this.windGain.gain.setTargetAtTime(0.02 + speedNorm * 0.13, now, 0.1);

    // Stall horn / GPWS sink warning pulse
    if ((physics.telemetry.stallWarning || physics.telemetry.sinkWarning) && now - this.lastBeep > 0.32) {
      this.lastBeep = now;
      this.playTone(physics.telemetry.stallWarning ? 920 : 620, 0.14, 'square', 0.16);
    }
  }

  playTone(freq, duration = 0.14, type = 'sine', gain = 0.22) {
    if (!this.started || !this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playGateChime() {
    this.playTone(660, 0.12, 'triangle', 0.25);
    setTimeout(() => this.playTone(990, 0.18, 'triangle', 0.25), 90);
  }

  playDropChime() {
    this.playTone(520, 0.10, 'sine', 0.24);
    setTimeout(() => this.playTone(780, 0.14, 'sine', 0.24), 85);
    setTimeout(() => this.playTone(1040, 0.22, 'triangle', 0.24), 170);
  }
}
