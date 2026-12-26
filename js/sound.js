// Web Audio API Sound Effects & Gentle Music-Box/Marimba BGM for Khu Vuon Tren May
const SoundFX = {
    enabled: localStorage.getItem('kvtm_sound') !== 'off',
    bgmEnabled: localStorage.getItem('kvtm_bgm') === 'on',
    ctx: null,
    bgmTimer: null,
    bgmStep: 0,
    bgmStarted: false,
    harvestCombo: 0,
    harvestComboTimer: null,

    initAutoBGM() {
        const startOnce = () => {
            if (this.enabled && this.bgmEnabled && !this.bgmStarted) {
                this.ensureCtx();
                this.startBGM();
            }
            window.removeEventListener('pointerdown', startOnce);
            window.removeEventListener('keydown', startOnce);
        };
        window.addEventListener('pointerdown', startOnce, { passive: true });
        window.addEventListener('keydown', startOnce, { passive: true });

        // Cleanly stop & close AudioContext before tab reload/close to avoid Electron audible-tab race
        const cleanupAudio = () => {
            this.stopBGM();
            if (this.ctx) {
                try { this.ctx.close(); } catch (e) {}
                this.ctx = null;
            }
        };
        window.addEventListener('beforeunload', cleanupAudio);
        window.addEventListener('pagehide', cleanupAudio);

        // Global wooden pop sound for every interactive button/tab across the entire game
        let lastPop = 0;
        document.addEventListener('click', (e) => {
            const btn = e.target.closest('button, .tab-btn, .sub-tab, .auth-tab, .admin-tab, .seed-chip, .res-barn');
            if (!btn || btn.disabled) return;
            const now = performance.now();
            if (now - lastPop > 70) {
                lastPop = now;
                this.playClick();
            }
        }, true);
    },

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
        if (this.enabled) {
            this.ensureCtx();
            this.playClick();
            if (this.bgmEnabled) this.startBGM();
        } else {
            this.stopBGM();
        }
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
        gain.gain.setValueAtTime(0.0008, now);
        gain.gain.exponentialRampToValueAtTime(vol, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.03);
    },

    // Crisp wooden button pop
    playClick() {
        const ctx = this.ensureCtx();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(760, now + 0.045);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.07);
    },

    // Seed plant gentle pop + chime
    playPlant() {
        this.tone(330, 0.08, 'triangle', 0.08, 0);
        this.tone(494, 0.11, 'sine', 0.07, 0.055);
        this.tone(659, 0.13, 'sine', 0.05, 0.11);
    },

    // Sparkling water splash (filtered noise burst + droplet pings)
    playWater() {
        const ctx = this.ensureCtx();
        if (!ctx) return;
        // Short filtered noise splash
        const bufSize = Math.floor(ctx.sampleRate * 0.16);
        const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
        const noise = ctx.createBufferSource();
        noise.buffer = buf;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1800, ctx.currentTime);
        filter.Q.setValueAtTime(2.2, ctx.currentTime);
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.06, ctx.currentTime);
        nGain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
        noise.connect(filter);
        filter.connect(nGain);
        nGain.connect(ctx.destination);
        noise.start();

        // Droplet chimes
        this.tone(660, 0.09, 'sine', 0.06, 0.02);
        this.tone(880, 0.10, 'sine', 0.06, 0.07);
        this.tone(1174, 0.12, 'sine', 0.05, 0.12);
    },

    // Ascending bell chime combo when harvesting multiple pots!
    playHarvest() {
        const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
        const base = scale[this.harvestCombo % scale.length];
        this.harvestCombo = Math.min(this.harvestCombo + 1, scale.length - 1);
        clearTimeout(this.harvestComboTimer);
        this.harvestComboTimer = setTimeout(() => { this.harvestCombo = 0; }, 1600);

        this.tone(base, 0.14, 'triangle', 0.09, 0);
        this.tone(base * 1.25, 0.16, 'sine', 0.08, 0.065);
        this.tone(base * 1.5, 0.22, 'sine', 0.07, 0.13);
    },

    playCoin() {
        this.tone(987.77, 0.08, 'sine', 0.08, 0);
        this.tone(1318.5, 0.18, 'sine', 0.08, 0.06);
    },

    playFanfare() {
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach((n, i) => this.tone(n, 0.24, 'triangle', 0.095, i * 0.075));
    },

    playLevelUp() {
        this.playFanfare();
    },

    // Cute cheerful pet chirp when tapped on cloud!
    playPetChirp() {
        this.tone(784, 0.08, 'sine', 0.09, 0);
        this.tone(1046.5, 0.12, 'triangle', 0.09, 0.075);
        this.tone(1318.5, 0.14, 'sine', 0.07, 0.16);
    },

    // Cute crunchy munch + happy sparkle chime when feeding a Zodiac pet!
    playPetEat() {
        this.tone(360, 0.055, 'triangle', 0.085, 0);
        this.tone(440, 0.055, 'triangle', 0.08, 0.075);
        this.tone(390, 0.055, 'triangle', 0.085, 0.15);
        this.tone(659.25, 0.11, 'sine', 0.08, 0.24);
        this.tone(880, 0.13, 'sine', 0.085, 0.32);
        this.tone(1046.5, 0.18, 'triangle', 0.09, 0.40);
    },

    // Energetic guard pet bark/alert when blocking a flower thief (80% guard)!
    playPetBark() {
        this.tone(520, 0.09, 'sawtooth', 0.07, 0);
        this.tone(680, 0.11, 'square', 0.07, 0.08);
        this.tone(520, 0.09, 'sawtooth', 0.07, 0.22);
        this.tone(760, 0.14, 'square', 0.08, 0.30);
    },

    // Deep warm rolling thunder rumble for Thunderstorm weather!
    playThunder() {
        const ctx = this.ensureCtx();
        if (!ctx) return;
        const now = ctx.currentTime;
        const dur = 1.65;
        const bufSize = Math.floor(ctx.sampleRate * dur);
        const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
        const data = buf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < bufSize; i++) {
            const t = i / bufSize;
            const white = Math.random() * 2 - 1;
            last = (last + 0.06 * white) / 1.06;
            const env = t < 0.06 ? (t / 0.06) : Math.pow(1 - t, 1.45) * (0.8 + 0.2 * Math.sin(t * 28));
            data[i] = last * 3.4 * env;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(340, now);
        filter.frequency.exponentialRampToValueAtTime(85, now + dur);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(now);
    },

    // Suspenseful 1.5s escalating drumroll & chime ticks for Mystery Blind Bag unboxing!
    playDrumroll() {
        const ctx = this.ensureCtx();
        if (!ctx) return;
        const steps = [0, 0.14, 0.27, 0.39, 0.50, 0.60, 0.69, 0.77, 0.84, 0.91, 0.97, 1.03, 1.08, 1.13, 1.18, 1.23, 1.28, 1.33, 1.38, 1.43];
        steps.forEach((delay, idx) => {
            const freq = 220 + idx * 34;
            this.tone(freq, 0.055, 'triangle', 0.065 + idx * 0.002, delay);
            if (idx % 3 === 0) this.tone(freq * 1.5, 0.045, 'sine', 0.04, delay + 0.02);
        });
    },

    // Blind Bag reveal sting (grand fanfare for rare/legendary, playful boing-chime for common!)
    playJackpotReveal(rarity = 'good') {
        if (rarity === 'legendary' || rarity === 'rare') {
            const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
            notes.forEach((n, i) => this.tone(n, 0.30, 'triangle', 0.11, i * 0.065));
            this.tone(2093, 0.45, 'sine', 0.08, 0.42);
        } else if (rarity === 'common') {
            this.tone(392, 0.14, 'triangle', 0.09, 0);
            this.tone(349.23, 0.16, 'triangle', 0.08, 0.12);
            this.tone(440, 0.22, 'sine', 0.07, 0.26);
        } else {
            this.playFanfare();
        }
    },

    playError() {
        this.tone(220, 0.14, 'sawtooth', 0.045, 0);
        this.tone(175, 0.16, 'sawtooth', 0.045, 0.09);
    },

    // Playful sneaky chirp when stealing a flower!
    playSteal() {
        this.tone(440, 0.07, 'triangle', 0.08, 0);
        this.tone(554.37, 0.07, 'triangle', 0.08, 0.06);
        this.tone(659.25, 0.08, 'triangle', 0.08, 0.12);
        this.tone(880, 0.15, 'sine', 0.09, 0.18);
    },

    // Funny busted sound when caught by Angel Statue / Gold Pot!
    playCaught() {
        this.tone(310, 0.12, 'sawtooth', 0.06, 0);
        this.tone(240, 0.18, 'sawtooth', 0.06, 0.11);
    },

    // Gentle fairytale music-box / marimba BGM loop
    startBGM() {
        if (!this.enabled || this.bgmTimer) return;
        this.bgmStarted = true;
        // Peaceful C-major pentatonic sky-garden lullaby
        const melody = [
            523.25, 659.25, 783.99, 659.25, 880.00, 783.99, 659.25, 0,
            587.33, 659.25, 783.99, 1046.50, 880.00, 783.99, 659.25, 0,
            523.25, 783.99, 880.00, 1046.50, 880.00, 783.99, 659.25, 587.33,
            523.25, 659.25, 587.33, 440.00, 523.25, 0, 0, 0
        ];
        this.bgmTimer = setInterval(() => {
            if (!this.enabled || document.hidden) return;
            const note = melody[this.bgmStep % melody.length];
            this.bgmStep++;
            if (note > 0) {
                this.tone(note, 0.42, 'sine', 0.022, 0);
                // Soft warm harmonic octave lower every 4th beat
                if (this.bgmStep % 4 === 1) {
                    this.tone(note * 0.5, 0.55, 'triangle', 0.014, 0);
                }
            }
        }, 480);
    },

    stopBGM() {
        if (this.bgmTimer) {
            clearInterval(this.bgmTimer);
            this.bgmTimer = null;
        }
    }
};

window.addEventListener('DOMContentLoaded', () => SoundFX.initAutoBGM());
