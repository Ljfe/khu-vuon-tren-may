// Synthesized fairytale sound effects using Web Audio API
const SoundFX = {
    enabled: localStorage.getItem('kvtm_sound') !== 'off',
    ctx: null,

    ensureCtx() {
        if (!this.enabled) return null;
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return null;
            this.ctx = new AudioCtx();
        }
        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }
        return this.ctx;
    },

    toggle() {
        this.enabled = !this.enabled;
        localStorage.setItem('kvtm_sound', this.enabled ? 'on' : 'off');
        if (this.enabled) this.playClick();
        return this.enabled;
    },

    tone(freq, dur, type = 'sine', vol = 0.08, delay = 0) {
        const ctx = this.ensureCtx();
        if (!ctx) return;
        const now = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(vol, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.02);
    },

    playClick() {
        this.tone(620, 0.07, 'triangle', 0.06);
    },

    playPlant() {
        this.tone(360, 0.09, 'sine', 0.08, 0);
        this.tone(520, 0.12, 'triangle', 0.07, 0.06);
    },

    playWater() {
        this.tone(500, 0.08, 'sine', 0.06, 0);
        this.tone(720, 0.1, 'sine', 0.06, 0.05);
        this.tone(940, 0.12, 'sine', 0.05, 0.1);
    },

    playHarvest() {
        this.tone(523.25, 0.1, 'triangle', 0.09, 0);
        this.tone(659.25, 0.1, 'triangle', 0.09, 0.07);
        this.tone(783.99, 0.16, 'triangle', 0.09, 0.14);
        this.tone(1046.5, 0.22, 'sine', 0.08, 0.2);
    },

    playCoin() {
        this.tone(987.77, 0.08, 'sine', 0.08, 0);
        this.tone(1318.5, 0.18, 'sine', 0.08, 0.06);
    },

    playLevelUp() {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((n, i) => this.tone(n, 0.22, 'triangle', 0.1, i * 0.08));
    },

    playError() {
        this.tone(220, 0.15, 'sawtooth', 0.05, 0);
        this.tone(175, 0.18, 'sawtooth', 0.05, 0.1);
    }
};
