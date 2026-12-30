// Web Audio API Sound Effects & Automatic Day/Night Romantic Piano BGM for Khu Vuon Tren May
const SoundFX = {
    enabled: localStorage.getItem('kvtm_sound') !== 'off',
    bgmEnabled: localStorage.getItem('kvtm_bgm') !== 'off',
    ctx: null,
    bgmMasterGain: null,
    bgmTimer: null,
    bgmStep: 0,
    bgmStarted: false,
    bgmMood: 'day', // 'day' (06:00-17:30) | 'night' (17:30-06:00)
    bgmFadeTimer: null,
    bgmAudioEl: null, // Optional custom MP3 player if window.KVTM_CUSTOM_BGM is configured
    harvestCombo: 0,
    harvestComboTimer: null,

    getAutoIsNight() {
        const now = new Date();
        const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
        const vn = new Date(utcMs + 7 * 3600000);
        const h = vn.getHours() + vn.getMinutes() / 60;
        return (h >= 17.5 || h < 6.0);
    },

    initAutoBGM() {
        this.bgmMood = this.getAutoIsNight() ? 'night' : 'day';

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

        // Pause/resume audio cleanly when tab sleeps (battery friendly on mobile!)
        document.addEventListener('visibilitychange', () => {
            if (!this.ctx) return;
            if (document.hidden) {
                if (this.bgmAudioEl && !this.bgmAudioEl.paused) {
                    try { this.bgmAudioEl.pause(); } catch (e) {}
                }
                if (this.ctx.state === 'running') {
                    this.ctx.suspend().catch(() => {});
                }
            } else if (this.enabled) {
                if (this.ctx.state === 'suspended') {
                    this.ctx.resume().catch(() => {});
                }
                if (this.bgmAudioEl && this.bgmEnabled && this.bgmStarted) {
                    this.bgmAudioEl.play().catch(() => {});
                }
            }
        });

        // Cleanly stop & close AudioContext before tab reload/close to avoid Electron audible-tab race
        const cleanupAudio = () => {
            this.stopBGM();
            if (this.ctx) {
                try { this.ctx.close(); } catch (e) {}
                this.ctx = null;
                this.bgmMasterGain = null;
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
            this.bgmMasterGain = this.ctx.createGain();
            this.bgmMasterGain.gain.setValueAtTime(0.85, this.ctx.currentTime);
            this.bgmMasterGain.connect(this.ctx.destination);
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

    // Warm acoustic piano / midnight lo-fi piano voice routed through bgmMasterGain
    playPianoNote(freq, dur = 1.4, vol = 0.036, mode = 'day') {
        const ctx = this.ensureCtx();
        if (!ctx || !this.bgmMasterGain || !freq || freq <= 0) return;
        const now = ctx.currentTime;

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        if (mode === 'day') {
            // Expressive warm acoustic grand piano (bright soft hammer -> mellow woody resonance)
            filter.frequency.setValueAtTime(Math.min(3400, freq * 5.2), now);
            filter.frequency.exponentialRampToValueAtTime(Math.max(480, freq * 1.6), now + dur * 0.85);
            filter.Q.setValueAtTime(0.8, now);
        } else {
            // Dreamy hushed lo-fi midnight piano / music-box
            filter.frequency.setValueAtTime(Math.min(1850, freq * 3.0), now);
            filter.frequency.exponentialRampToValueAtTime(Math.max(320, freq * 1.15), now + dur * 0.9);
            filter.Q.setValueAtTime(0.6, now);
        }

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0005, now);
        env.gain.linearRampToValueAtTime(vol, now + (mode === 'day' ? 0.018 : 0.032));
        env.gain.exponentialRampToValueAtTime(vol * 0.42, now + dur * 0.35);
        env.gain.exponentialRampToValueAtTime(0.0005, now + dur);

        // Fundamental + gentle 2nd harmonic (piano string warmth) + delicate 3rd overtone
        const osc1 = ctx.createOscillator();
        osc1.type = mode === 'day' ? 'triangle' : 'sine';
        osc1.frequency.setValueAtTime(freq, now);

        const osc2 = ctx.createOscillator();
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(freq * 2, now);
        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(mode === 'day' ? 0.28 : 0.16, now);
        g2.gain.exponentialRampToValueAtTime(0.01, now + dur * 0.55);

        const osc3 = ctx.createOscillator();
        osc3.type = 'sine';
        osc3.frequency.setValueAtTime(freq * (mode === 'day' ? 3 : 4), now);
        const g3 = ctx.createGain();
        g3.gain.setValueAtTime(mode === 'day' ? 0.08 : 0.06, now);
        g3.gain.exponentialRampToValueAtTime(0.005, now + dur * 0.28);

        osc1.connect(filter);
        osc2.connect(g2); g2.connect(filter);
        osc3.connect(g3); g3.connect(filter);
        filter.connect(env);
        env.connect(this.bgmMasterGain);

        osc1.start(now); osc2.start(now); osc3.start(now);
        const stopAt = now + dur + 0.05;
        osc1.stop(stopAt); osc2.stop(stopAt); osc3.stop(stopAt);
    },

    // Smoothly crossfade BGM when Day (06:00-17:30) <-> Night (17:30-06:00) switches!
    setDayNight(isNight) {
        const nextMood = isNight ? 'night' : 'day';
        if (this.bgmMood === nextMood) return;
        this.bgmMood = nextMood;
        if (!this.bgmStarted || !this.enabled || !this.bgmEnabled) return;

        // Smooth fade-out -> switch track -> fade-in
        clearTimeout(this.bgmFadeTimer);
        if (this.bgmAudioEl) {
            this._crossfadeCustomAudio(nextMood);
            return;
        }
        const ctx = this.ctx;
        if (ctx && this.bgmMasterGain) {
            const now = ctx.currentTime;
            try {
                this.bgmMasterGain.gain.cancelScheduledValues(now);
                this.bgmMasterGain.gain.setValueAtTime(this.bgmMasterGain.gain.value, now);
                this.bgmMasterGain.gain.linearRampToValueAtTime(0.001, now + 0.9);
            } catch (e) {}
            this.bgmFadeTimer = setTimeout(() => {
                this._stopLoopOnly();
                this.bgmStep = 0;
                this._startSynthLoop();
                if (this.ctx && this.bgmMasterGain && this.enabled) {
                    const t = this.ctx.currentTime;
                    this.bgmMasterGain.gain.cancelScheduledValues(t);
                    this.bgmMasterGain.gain.setValueAtTime(0.001, t);
                    this.bgmMasterGain.gain.linearRampToValueAtTime(0.85, t + 1.2);
                }
            }, 950);
        } else {
            this._stopLoopOnly();
            this.bgmStep = 0;
            this._startSynthLoop();
        }
    },

    _crossfadeCustomAudio(nextMood) {
        const cfg = window.KVTM_CUSTOM_BGM;
        const src = cfg && cfg[nextMood];
        if (!src || !this.bgmAudioEl) return;
        const el = this.bgmAudioEl;
        let vol = el.volume;
        const fadeOut = setInterval(() => {
            vol = Math.max(0, vol - 0.06);
            el.volume = vol;
            if (vol <= 0.02) {
                clearInterval(fadeOut);
                el.src = src;
                el.play().catch(() => {});
                const fadeIn = setInterval(() => {
                    vol = Math.min(0.45, vol + 0.04);
                    el.volume = vol;
                    if (vol >= 0.45) clearInterval(fadeIn);
                }, 70);
            }
        }, 65);
    },

    // Day Piano ("The Way I Still Love You" inspired: warm F-major romantic ballad)
    // Night Lo-Fi Piano ("7% - Xmaswu" inspired: soft Eb-major / Cm9 midnight lullaby)
    _startSynthLoop() {
        if (!this.enabled || !this.bgmEnabled || this.bgmTimer) return;
        const mood = this.bgmMood;

        // Frequency helper map (Hz)
        const N = {
            Bb2: 116.54, C3: 130.81, D3: 146.83, Eb3: 155.56, F3: 174.61, G3: 196.00, Ab3: 207.65, A3: 220.00, Bb3: 233.08,
            C4: 261.63, D4: 293.66, Eb4: 311.13, E4: 329.63, F4: 349.23, G4: 392.00, Ab4: 415.30, A4: 440.00, Bb4: 466.16,
            C5: 523.25, D5: 587.33, Eb5: 622.25, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00
        };

        // Day track: 32-step romantic slow piano arpeggio + singing melody (F -> Dm -> Bb -> C)
        const daySteps = [
            // Bar 1: F major (warm longing motif)
            { b: N.F3,  m: N.A4,  d: 1.5 }, { b: N.C4,  m: 0,     d: 1.1 }, { b: N.F4,  m: N.C5,  d: 1.4 }, { b: N.A4,  m: N.D5,  d: 1.4 },
            { b: N.C4,  m: N.C5,  d: 1.8 }, { b: N.F4,  m: 0,     d: 1.1 }, { b: N.A4,  m: N.A4,  d: 1.3 }, { b: N.C4,  m: N.G4,  d: 1.3 },
            // Bar 2: D minor 7 (tender descending phrase)
            { b: N.D3,  m: N.F4,  d: 1.6 }, { b: N.A3,  m: 0,     d: 1.1 }, { b: N.D4,  m: N.A4,  d: 1.4 }, { b: N.F4,  m: N.C5,  d: 1.5 },
            { b: N.A3,  m: N.Bb4, d: 1.8 }, { b: N.D4,  m: 0,     d: 1.1 }, { b: N.F4,  m: N.A4,  d: 1.4 }, { b: N.A3,  m: N.G4,  d: 1.3 },
            // Bar 3: Bb major 7 (soaring nostalgic lift)
            { b: N.Bb2, m: N.F4,  d: 1.6 }, { b: N.F3,  m: 0,     d: 1.1 }, { b: N.Bb3, m: N.D5,  d: 1.6 }, { b: N.D4,  m: N.F5,  d: 1.5 },
            { b: N.F3,  m: N.E5,  d: 1.7 }, { b: N.Bb3, m: N.D5,  d: 1.3 }, { b: N.D4,  m: N.C5,  d: 1.4 }, { b: N.F3,  m: N.A4,  d: 1.3 },
            // Bar 4: C9sus4 -> C7 (gentle resolution)
            { b: N.C3,  m: N.G4,  d: 1.6 }, { b: N.G3,  m: 0,     d: 1.1 }, { b: N.C4,  m: N.A4,  d: 1.4 }, { b: N.E4,  m: N.G4,  d: 1.6 },
            { b: N.G3,  m: N.F4,  d: 2.0 }, { b: N.C4,  m: 0,     d: 1.2 }, { b: N.E4,  m: N.G4,  d: 1.4 }, { b: 0,     m: 0,     d: 1.0 }
        ];

        // Night track: 32-step hushed lo-fi piano / music-box ("7% - Xmaswu" vibe: EbMaj7 -> Cm9 -> AbMaj7 -> Bb6/9)
        const nightSteps = [
            // Bar 1: EbMaj7
            { b: N.Eb3, c: [N.G3, N.Bb3, N.D4], m: N.G4,  d: 2.1 }, { b: 0, m: 0, d: 1.0 },
            { b: 0,     m: N.Bb4, d: 1.6 }, { b: 0, m: N.D5, d: 1.7 },
            { b: N.Bb3, m: N.C5,  d: 1.9 }, { b: 0, m: 0, d: 1.0 },
            { b: 0,     m: N.Bb4, d: 1.5 }, { b: 0, m: N.G4, d: 1.5 },
            // Bar 2: Cm9
            { b: N.C3,  c: [N.G3, N.Bb3, N.D4], m: N.Eb4, d: 2.1 }, { b: 0, m: 0, d: 1.0 },
            { b: 0,     m: N.G4,  d: 1.6 }, { b: 0, m: N.Bb4, d: 1.6 },
            { b: N.G3,  m: N.D5,  d: 1.9 }, { b: 0, m: N.C5, d: 1.5 },
            { b: 0,     m: N.Bb4, d: 1.6 }, { b: 0, m: 0, d: 1.0 },
            // Bar 3: AbMaj7
            { b: N.Ab3, c: [N.C4, N.Eb4, N.G4], m: N.C5,  d: 2.1 }, { b: 0, m: 0, d: 1.0 },
            { b: 0,     m: N.Bb4, d: 1.6 }, { b: 0, m: N.G4, d: 1.6 },
            { b: N.Eb4, m: N.F4,  d: 1.9 }, { b: 0, m: N.G4, d: 1.5 },
            { b: 0,     m: N.Eb4, d: 1.7 }, { b: 0, m: 0, d: 1.0 },
            // Bar 4: Bb6/9
            { b: N.Bb2, c: [N.F3, N.C4, N.D4],  m: N.F4,  d: 2.2 }, { b: 0, m: 0, d: 1.0 },
            { b: 0,     m: N.G4,  d: 1.6 }, { b: 0, m: N.F4, d: 1.6 },
            { b: N.F3,  m: N.Eb4, d: 2.1 }, { b: 0, m: 0, d: 1.0 },
            { b: 0,     m: N.D4,  d: 1.6 }, { b: 0, m: 0, d: 1.0 }
        ];

        const track = mood === 'night' ? nightSteps : daySteps;
        const stepMs = mood === 'night' ? 540 : 475;

        const playStep = () => {
            if (!this.enabled || !this.bgmEnabled || document.hidden) return;
            const s = track[this.bgmStep % track.length];
            this.bgmStep++;
            if (!s) return;
            if (s.b) this.playPianoNote(s.b, s.d * 1.1, mood === 'night' ? 0.024 : 0.026, mood);
            if (s.c && s.c.length) {
                s.c.forEach((cf, idx) => {
                    setTimeout(() => {
                        if (this.enabled && !document.hidden) {
                            this.playPianoNote(cf, s.d * 0.95, 0.015, mood);
                        }
                    }, idx * 42);
                });
            }
            if (s.m) this.playPianoNote(s.m, s.d, mood === 'night' ? 0.030 : 0.034, mood);
        };

        playStep();
        this.bgmTimer = setInterval(playStep, stepMs);
    },

    _stopLoopOnly() {
        if (this.bgmTimer) {
            clearInterval(this.bgmTimer);
            this.bgmTimer = null;
        }
    },

    startBGM() {
        if (!this.enabled || !this.bgmEnabled) return;
        this.bgmStarted = true;
        // Optional custom MP3 mode if user sets window.KVTM_CUSTOM_BGM = { day: 'assets/audio/bgm_day.mp3', night: 'assets/audio/bgm_night.mp3' }
        const custom = window.KVTM_CUSTOM_BGM;
        if (custom && custom[this.bgmMood]) {
            if (!this.bgmAudioEl) {
                this.bgmAudioEl = new Audio(custom[this.bgmMood]);
                this.bgmAudioEl.loop = true;
                this.bgmAudioEl.volume = 0.45;
                this.bgmAudioEl.addEventListener('error', () => {
                    // Graceful fallback to built-in Web Audio piano if MP3 is missing
                    this.bgmAudioEl = null;
                    this._startSynthLoop();
                });
            }
            this.bgmAudioEl.play().catch(() => {});
            return;
        }
        const ctx = this.ensureCtx();
        if (ctx && this.bgmMasterGain) {
            const now = ctx.currentTime;
            this.bgmMasterGain.gain.cancelScheduledValues(now);
            this.bgmMasterGain.gain.setValueAtTime(0.001, now);
            this.bgmMasterGain.gain.linearRampToValueAtTime(0.85, now + 1.0);
        }
        this._startSynthLoop();
    },

    stopBGM() {
        clearTimeout(this.bgmFadeTimer);
        this._stopLoopOnly();
        if (this.bgmAudioEl) {
            try { this.bgmAudioEl.pause(); } catch (e) {}
        }
    }
};

window.addEventListener('DOMContentLoaded', () => SoundFX.initAutoBGM());
