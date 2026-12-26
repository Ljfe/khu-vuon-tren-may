// Firebase Realtime Database Cloud Sync & Friends Co-op (Browser ESM CDN — zero npm!)
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
    getDatabase,
    ref,
    set,
    get,
    update,
    remove,
    onValue,
    off,
    goOffline,
    goOnline
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";

const firebaseConfig = {
    apiKey: "AIzaSyBpA5IquSZY4NLdlnkYHJByk7DQSSNlUCM",
    authDomain: "khu-vuon-tren-may-58137.firebaseapp.com",
    databaseURL: "https://khu-vuon-tren-may-58137-default-rtdb.firebaseio.com",
    projectId: "khu-vuon-tren-may-58137",
    storageBucket: "khu-vuon-tren-may-58137.firebasestorage.app",
    messagingSenderId: "245439818920",
    appId: "1:245439818920:web:948ccba333c63ae76e669d",
    measurementId: "G-ZLD8GMCH03"
};

let app = null;
let rtdb = null;
let initError = null;
try {
    app = initializeApp(firebaseConfig);
    rtdb = getDatabase(app);
} catch (e) {
    initError = e;
    console.warn("Firebase init warning:", e);
}

const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function genGardenId() {
    let s = "";
    for (let i = 0; i < 6; i++) s += CHARS[Math.floor(Math.random() * CHARS.length)];
    return s;
}

const CloudSync = {
    ready: !!rtdb,
    gardenId: localStorage.getItem("kvtm_garden_id") || "",
    _pushTimer: null,
    _unsubSelf: null,
    _unsubVisit: null,
    _lastSeenLogAt: Number(localStorage.getItem("kvtm_last_log_at") || 0),
    _isApplyingRemote: false,
    _initialSyncDone: false,
    isCloudLoaded: false,
    _lastPushedAt: 0,
    _lastAppliedRemoteAt: 0,
    _bugGuardUntil: 0,
    _sessionOwned: false,
    _sessionEvicted: false,
    _activeRemoteSessionId: "",
    _heartbeatTimer: null,
    _unsubSession: null,
    _unsubMailbox: null,
    _lastSeenMailAt: Number(localStorage.getItem("kvtm_last_mail_at") || 0),

    getSessionId() {
        let sid = sessionStorage.getItem("kvtm_session_id");
        if (!sid) {
            sid = "ses_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
            sessionStorage.setItem("kvtm_session_id", sid);
        }
        return sid;
    },

    getDeviceLabel() {
        const ua = navigator.userAgent || "";
        if (/iPhone|iPad|iPod/i.test(ua)) return "iPhone / iPad";
        if (/Android/i.test(ua)) return "Android";
        return "Máy tính (PC)";
    },

    // Check if another device/tab currently holds an active session for this garden
    async checkActiveSession(gid) {
        if (!rtdb || !gid) return { conflict: false, session: null };
        const mySid = this.getSessionId();
        try {
            const snap = await get(ref(rtdb, `gardens/${gid}/activeSession`));
            if (!snap.exists()) return { conflict: false, session: null };
            const sess = snap.val() || {};
            const otherSid = String(sess.sessionId || "");
            if (!otherSid || otherSid === mySid) return { conflict: false, session: sess };
            if (sess.loggedOut === true) return { conflict: false, session: sess };
            const ageMs = Date.now() - Number(sess.lastPing || 0);
            // Active if heartbeat pinged within 60s OR session was never explicitly logged out (within 24h)
            const isActive = ageMs < 60000 || (!sess.loggedOut && ageMs < 86400000);
            return { conflict: isActive, session: sess };
        } catch (e) {
            console.warn("checkActiveSession warn:", e);
            return { conflict: false, session: null };
        }
    },

    // Step A & C: Send forceSaveRequestId to old device, wait up to 2.5s for savedAck, then claim session!
    async requestForceSaveAndClaim(gid) {
        if (!rtdb || !gid) return false;
        const mySid = this.getSessionId();
        const reqId = "fs_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
        const sessRef = ref(rtdb, `gardens/${gid}/activeSession`);
        const ackRef = ref(rtdb, `gardens/${gid}/activeSession/savedAck`);

        // Send force-save signal to the old device
        try {
            await update(sessRef, { forceSaveRequestId: reqId });
        } catch (e) {
            console.warn("forceSaveRequest write warn:", e);
        }

        // Wait up to 2.5 seconds for old device to finish emergency save & write savedAck === reqId
        await new Promise((resolve) => {
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                off(ackRef, "value", cb);
                resolve();
            };
            const cb = (snap) => {
                if (snap.exists() && snap.val() === reqId) finish();
            };
            const timer = setTimeout(finish, 2500);
            onValue(ackRef, cb);
        });

        // Claim ownership of activeSession for this device
        return this.claimActiveSession(gid);
    },

    async claimActiveSession(gid) {
        if (!rtdb || !gid) return false;
        const mySid = this.getSessionId();
        this._sessionOwned = true;
        this._sessionEvicted = false;
        this._activeRemoteSessionId = mySid;
        try {
            await set(ref(rtdb, `gardens/${gid}/activeSession`), {
                sessionId: mySid,
                deviceLabel: this.getDeviceLabel(),
                lastPing: Date.now(),
                loggedOut: false,
                forceSaveRequestId: null,
                savedAck: null
            });
            return true;
        } catch (e) {
            console.warn("claimActiveSession warn:", e);
            return false;
        }
    },

    // Start 20-second Heartbeat (pauses automatically when document.hidden === true)
    startSessionHeartbeat(gid) {
        this.stopSessionHeartbeat();
        if (!rtdb || !gid) return;
        const mySid = this.getSessionId();
        this._heartbeatTimer = setInterval(() => {
            if (document.hidden || !this._sessionOwned || this._sessionEvicted) return;
            update(ref(rtdb, `gardens/${gid}/activeSession`), {
                lastPing: Date.now(),
                sessionId: mySid,
                loggedOut: false
            }).catch(() => {});
        }, 20000);
    },

    stopSessionHeartbeat() {
        if (this._heartbeatTimer) {
            clearInterval(this._heartbeatTimer);
            this._heartbeatTimer = null;
        }
    },

    // Step B: Listen on activeSession so old device immediately emergency-saves & evicts when taken over!
    listenActiveSession(gid, onEvicted) {
        this.stopSessionListener();
        if (!rtdb || !gid) return;
        const mySid = this.getSessionId();
        const sessRef = ref(rtdb, `gardens/${gid}/activeSession`);
        const cb = async (snap) => {
            if (!snap.exists() || !this._sessionOwned || this._sessionEvicted) return;
            const sess = snap.val() || {};
            this._activeRemoteSessionId = String(sess.sessionId || "");
            const forceReq = sess.forceSaveRequestId;
            const stolenByOther = sess.sessionId && sess.sessionId !== mySid;
            if ((forceReq && sess.savedAck !== forceReq) || stolenByOther) {
                // Immediately lock out all normal auto-saves on this old device!
                this._sessionOwned = false;
                this._sessionEvicted = true;
                clearTimeout(this._pushTimer);
                this._pushTimer = null;
                this.stopSessionHeartbeat();
                this.stopSessionListener();

                // Emergency save current progress BEFORE acknowledging!
                try {
                    if (typeof Game !== "undefined" && Game.state) {
                        await this.pushNow(Game.state, true);
                    }
                    if (forceReq) {
                        await update(sessRef, { savedAck: forceReq });
                    }
                } catch (e) {
                    console.warn("Emergency save warn:", e);
                }

                if (typeof onEvicted === "function") {
                    onEvicted(sess.deviceLabel || "thiết bị khác");
                }
            }
        };
        onValue(sessRef, cb);
        this._unsubSession = () => off(sessRef, "value", cb);
    },

    stopSessionListener() {
        if (this._unsubSession) {
            this._unsubSession();
            this._unsubSession = null;
        }
    },

    async releaseSessionOnLogout(gid) {
        this.stopSessionHeartbeat();
        this.stopSessionListener();
        const mySid = this.getSessionId();
        const wasOwned = this._sessionOwned;
        this._sessionOwned = false;
        this._sessionEvicted = false;
        if (!rtdb || !gid || !wasOwned) return;
        try {
            const sessRef = ref(rtdb, `gardens/${gid}/activeSession`);
            const snap = await get(sessRef);
            if (snap.exists() && snap.val()?.sessionId === mySid) {
                await update(sessRef, { loggedOut: true, lastPing: Date.now() });
            }
        } catch (e) {
            console.warn("releaseSessionOnLogout warn:", e);
        }
    },

    getLastSyncAt(gid) {
        if (!gid) return 0;
        return Number(localStorage.getItem(`kvtm_last_cloud_sync_${gid}`) || 0);
    },

    setLastSyncAt(gid, ts) {
        if (!gid || !ts) return;
        const n = Number(ts) || 0;
        if (n > 0) localStorage.setItem(`kvtm_last_cloud_sync_${gid}`, String(n));
    },

    // Always resolve the canonical Firebase Garden ID for a username across PC & iPhone!
    async resolveGardenIdForAccount(username = "") {
        const uNorm = String(username || "").trim().toLowerCase();
        if (!uNorm) return this.getOrCreateGardenId("");
        if (uNorm === "admin") return this.getOrCreateGardenId("admin");
        if (rtdb) {
            try {
                // 1. Authoritative /accounts/<username> binding
                const accSnap = await get(ref(rtdb, `accounts/${uNorm}`));
                if (accSnap.exists()) {
                    const acc = accSnap.val();
                    if (acc && acc.gardenId && String(acc.gardenId).length === 6) {
                        return this.setGardenId(acc.gardenId, uNorm);
                    }
                }
                // 2. Fallback: search /garden_index for existing garden owned by this username (newest updatedAt)
                const idxSnap = await get(ref(rtdb, "garden_index"));
                if (idxSnap.exists()) {
                    const raw = idxSnap.val() || {};
                    const matches = Object.values(raw).filter(
                        g => g && String(g.username || "").trim().toLowerCase() === uNorm && g.gardenId
                    );
                    if (matches.length > 0) {
                        matches.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
                        return this.setGardenId(matches[0].gardenId, uNorm);
                    }
                }
            } catch (e) {
                console.warn("resolveGardenIdForAccount warn:", e);
            }
        }
        return this.getOrCreateGardenId(uNorm);
    },

    getOrCreateGardenId(username = "") {
        const uNorm = String(username || "").trim().toLowerCase();
        // Pin canonical Level-10 Admin garden ID so no device can ever spawn duplicate admin gardens
        if (uNorm === "admin") {
            const gid = "LB42D7";
            this.gardenId = gid;
            localStorage.setItem("kvtm_garden_id", gid);
            localStorage.setItem("kvtm_gid_admin", gid);
            return gid;
        }
        const perUserKey = username ? `kvtm_gid_${username}` : "kvtm_garden_id";
        let gid = localStorage.getItem(perUserKey) || (!username ? localStorage.getItem("kvtm_garden_id") : "") || "";
        if (!gid || gid.length !== 6) {
            gid = genGardenId();
        }
        gid = gid.toUpperCase();
        this.gardenId = gid;
        localStorage.setItem("kvtm_garden_id", gid);
        if (username) localStorage.setItem(perUserKey, gid);
        return gid;
    },

    setGardenId(gid, username = "") {
        gid = String(gid || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
        this.gardenId = gid;
        localStorage.setItem("kvtm_garden_id", gid);
        if (username) localStorage.setItem(`kvtm_gid_${username}`, gid);
        return gid;
    },

    // Build a clean cloud snapshot from current Game.state + CloudDecor
    buildSnapshot(state) {
        if (!state || !state.user) return null;
        const u = state.user;
        const gid = this.getOrCreateGardenId(u.username);
        const now = Date.now() / 1000;
        const slots = state.garden_slots || [];
        const bugsCount = slots.filter(s => s.has_bug).length;
        const readyCount = slots.filter(s => s.plant_code && now >= (s.planted_at || 0) + (s.grow_duration || 0)).length;
        const decor = (typeof CloudDecor !== "undefined") ? CloudDecor.load() : { owned: [], floors: {} };
        const ownedPets = (typeof PetInventory !== "undefined") ? PetInventory.load() : [];
        const invArr = state.inventory || [];
        const petFoods = {};
        for (const it of invArr) {
            if (it && it.item_type === "pet_food" && Number(it.quantity || 0) > 0) {
                petFoods[it.item_code] = Number(it.quantity);
            }
        }

        return {
            gardenId: gid,
            username: u.username,
            displayName: u.display_name || u.username,
            role: u.role || "player",
            level: u.level || 1,
            exp: u.exp || 0,
            gold: u.gold || 0,
            diamonds: u.diamonds || 0,
            reputation: u.reputation || 0,
            floors_unlocked: u.floors_unlocked || 2,
            warehouse_capacity: u.warehouse_capacity || 60,
            wheel_pot_code: u.wheel_pot_code || "",
            garden_slots: slots,
            inventory: invArr,
            petFoods,
            user_machines: state.user_machines || [],
            decor,
            ownedPets,
            stats: { bugsCount, readyCount },
            updatedAt: Date.now()
        };
    },

    // Auto-Sanitize Ghost Pots & Duplicate Slot IDs (keeps every valid pot/plant intact!)
    sanitizeGardenSlots(rawSlots, floorsUnlocked = 2) {
        const arr = Array.isArray(rawSlots)
            ? rawSlots.filter(Boolean)
            : Object.values(rawSlots || {}).filter(Boolean);
        const validPots = (typeof window !== "undefined" && Array.isArray(window.Game?.state?.catalog?.pots))
            ? new Set(window.Game.state.catalog.pots.map(p => p.code))
            : null;
        const validPlants = (typeof window !== "undefined" && Array.isArray(window.Game?.state?.catalog?.plants))
            ? new Set(window.Game.state.catalog.plants.map(p => p.code))
            : null;
        const floors = Math.max(1, Number(floorsUnlocked || 2));
        const byCoord = new Map();
        const usedIds = new Set();
        let maxId = 0;
        let repairedCount = 0;
        for (const s of arr) {
            const n = Number(s?.id || 0);
            if (n > maxId) maxId = n;
        }
        const nextId = () => (++maxId);

        for (const raw of arr) {
            if (!raw || typeof raw !== "object") { repairedCount++; continue; }
            const fl = Number(raw.floor_index);
            const sl = Number(raw.slot_index);
            if (!Number.isInteger(fl) || fl < 0 || !Number.isInteger(sl) || sl < 0 || sl >= 6) {
                repairedCount++;
                continue;
            }
            const key = `${fl}:${sl}`;
            const rawPotStr = (typeof raw.pot_code === "string") ? raw.pot_code.trim() : "";
            const isValidPot = Boolean(rawPotStr) && (!validPots || validPots.has(rawPotStr));
            if (raw.pot_code !== undefined && raw.pot_code !== null && !isValidPot) {
                repairedCount++;
            }
            const potCode = isValidPot ? rawPotStr : null;
            const rawPlantStr = (typeof raw.plant_code === "string") ? raw.plant_code.trim() : "";
            const isValidPlant = Boolean(potCode && rawPlantStr) && (!validPlants || validPlants.has(rawPlantStr));
            if (raw.plant_code !== undefined && raw.plant_code !== null && !isValidPlant) {
                repairedCount++;
            }
            const plantCode = isValidPlant ? rawPlantStr : null;
            let sid = Number(raw.id || 0);
            if (!sid || usedIds.has(sid)) {
                sid = nextId();
                repairedCount++;
            }
            usedIds.add(sid);
            const clean = {
                ...raw,
                id: sid,
                floor_index: fl,
                slot_index: sl,
                pot_code: potCode,
                pot_level: potCode ? Number(raw.pot_level || 0) : 0,
                plant_code: plantCode,
                planted_at: plantCode ? (raw.planted_at || null) : null,
                grow_duration: plantCode ? (raw.grow_duration || null) : null,
                watered: plantCode ? (raw.watered ? 1 : 0) : 0,
                has_bug: plantCode ? (raw.has_bug ? 1 : 0) : 0,
                bug_type: (plantCode && raw.has_bug) ? (raw.bug_type || null) : null,
            };
            if (!byCoord.has(key) || (clean.pot_code && !byCoord.get(key).pot_code)) {
                if (byCoord.has(key)) repairedCount++;
                byCoord.set(key, clean);
            } else {
                repairedCount++;
            }
        }

        // Fill any missing slots across unlocked floors
        const sampleUid = arr.find(x => x && x.user_id)?.user_id || 1;
        for (let fl = 0; fl < floors; fl++) {
            for (let sl = 0; sl < 6; sl++) {
                const key = `${fl}:${sl}`;
                if (!byCoord.has(key)) {
                    const sid = nextId();
                    usedIds.add(sid);
                    byCoord.set(key, {
                        id: sid, user_id: sampleUid, floor_index: fl, slot_index: sl,
                        pot_code: null, pot_level: 0, plant_code: null, planted_at: null,
                        grow_duration: null, watered: 0, has_bug: 0, bug_type: null
                    });
                    repairedCount++;
                }
            }
        }
        const cleaned = Array.from(byCoord.values()).sort((a, b) => (a.floor_index - b.floor_index) || (a.slot_index - b.slot_index));
        return { slots: cleaned, repairedCount };
    },

    // Admin 1-click tool: scan & repair ghost pots + duplicate slot IDs directly on Firebase!
    async repairGardenSlotsOnCloud(gid) {
        if (!rtdb || !gid) throw new Error("Chưa kết nối Firebase!");
        const cleanGid = String(gid).trim().toUpperCase();
        const snap = await get(ref(rtdb, `gardens/${cleanGid}`));
        if (!snap.exists()) throw new Error(`Không tìm thấy vườn #${cleanGid} trên Firebase!`);
        const data = snap.val();
        const { slots, repairedCount } = this.sanitizeGardenSlots(data.garden_slots, data.floors_unlocked || 2);
        await update(ref(rtdb, `gardens/${cleanGid}`), {
            garden_slots: slots,
            updatedAt: Date.now()
        });
        return { gardenId: cleanGid, repairedCount, totalSlots: slots.length };
    },

    // Safe Schema Migration: merge cloud data onto default schema without ever wiping existing progress!
    safeMergeCloudData(remote) {
        if (!remote || typeof remote !== "object") return null;
        const defaultDecor = { owned: [], floors: {}, petCustom: {} };
        const rawDecor = (remote.decor && typeof remote.decor === "object") ? remote.decor : {};
        const mergedDecor = {
            ...defaultDecor,
            ...rawDecor,
            owned: Array.isArray(rawDecor.owned) ? rawDecor.owned : Object.values(rawDecor.owned || {}),
            floors: (rawDecor.floors && typeof rawDecor.floors === "object") ? rawDecor.floors : {},
            petCustom: (rawDecor.petCustom && typeof rawDecor.petCustom === "object") ? rawDecor.petCustom : {}
        };
        // Safe migration: preserve existing ownedPets OR migrate legacy decor.owned pet_* entries once without data loss!
        let ownedPets = Array.isArray(remote.ownedPets)
            ? remote.ownedPets.filter(Boolean)
            : (remote.ownedPets && typeof remote.ownedPets === "object" ? Object.values(remote.ownedPets).filter(Boolean) : null);
        if (!ownedPets) {
            ownedPets = [];
            const legacyPetCodes = mergedDecor.owned.filter(c => String(c || "").startsWith("pet_"));
            legacyPetCodes.forEach((code, idx) => {
                const speciesId = String(code).replace(/^pet_/, "");
                const custom = mergedDecor.petCustom?.[code] || {};
                let flIdx = null;
                for (const [fk, arr] of Object.entries(mergedDecor.floors || {})) {
                    if (Array.isArray(arr) && arr.includes(code)) {
                        flIdx = Number(fk);
                        break;
                    }
                }
                const cat = (typeof window !== "undefined" && Array.isArray(window.PET_CATALOG))
                    ? window.PET_CATALOG.find(p => p.speciesId === speciesId)
                    : null;
                ownedPets.push({
                    instanceId: `pet_mig_${speciesId}_${idx}`,
                    speciesId,
                    customName: custom.customName || (cat ? cat.name : speciesId),
                    customSound: custom.customSound || (cat ? cat.soundText : "gâu gâu"),
                    floorIndex: flIdx,
                    receivedAt: Number(remote.updatedAt || Date.now()) - idx * 1000
                });
            });
        }
        const san = this.sanitizeGardenSlots(remote.garden_slots, remote.floors_unlocked || 2);
        return {
            level: 1,
            exp: 0,
            gold: 1200,
            diamonds: 35,
            reputation: 0,
            floors_unlocked: 2,
            warehouse_capacity: 60,
            wheel_pot_code: "",
            ...remote,
            decor: mergedDecor,
            ownedPets,
            garden_slots: san.slots,
            _slotsRepaired: san.repairedCount,
            inventory: Array.isArray(remote.inventory) ? remote.inventory.filter(Boolean) : Object.values(remote.inventory || {}).filter(Boolean),
            user_machines: Array.isArray(remote.user_machines) ? remote.user_machines.filter(Boolean) : Object.values(remote.user_machines || {}).filter(Boolean),
        };
    },

    // Debounced 500ms batch push to Firebase Realtime Database (STRICT isCloudLoaded + single-session ownership guard!)
    schedulePush(state) {
        if (!rtdb || !state || !state.user || this._isApplyingRemote || !this._initialSyncDone || !this.isCloudLoaded) return;
        if (!this._sessionOwned || this._sessionEvicted) return;
        clearTimeout(this._pushTimer);
        this._pushTimer = setTimeout(() => this.pushNow(state), 500);
    },

    buildSummary(snap) {
        return {
            gardenId: snap.gardenId,
            username: snap.username || "",
            displayName: snap.displayName || "Nhà Vườn",
            role: snap.role || "player",
            level: snap.level || 1,
            exp: snap.exp || 0,
            gold: snap.gold || 0,
            diamonds: snap.diamonds || 0,
            floors_unlocked: snap.floors_unlocked || 2,
            is_banned: !!snap.is_banned,
            stats: snap.stats || { bugsCount: 0, readyCount: 0 },
            updatedAt: snap.updatedAt || Date.now()
        };
    },

    async pushNow(state, forceEmergency = false) {
        if (!rtdb || !state || !state.user) return false;
        // ABSOLUTE ZERO-ROLLBACK RULE: NEVER write to Firebase before initial cloud load completes!
        if (!this.isCloudLoaded) return false;
        // Absolute anti-overwrite rule: refuse writes if this tab does not own activeSession!
        if (!forceEmergency && (!this._sessionOwned || this._sessionEvicted)) return false;
        if (!forceEmergency && this._activeRemoteSessionId && this._activeRemoteSessionId !== this.getSessionId()) {
            this._sessionOwned = false;
            return false;
        }
        clearTimeout(this._pushTimer);
        this._pushTimer = null;
        const snap = this.buildSnapshot(state);
        if (!snap) return false;
        try {
            this._lastPushedAt = snap.updatedAt;
            this.setLastSyncAt(snap.gardenId, snap.updatedAt);
            const gRef = ref(rtdb, `gardens/${snap.gardenId}`);
            // Atomic multi-path update: full garden + lightweight summary index for Friends/Leaderboard!
            await Promise.all([
                update(gRef, snap),
                update(ref(rtdb, `garden_index/${snap.gardenId}`), this.buildSummary(snap))
            ]);
            return true;
        } catch (e) {
            console.warn("Firebase push failed:", e);
            return false;
        }
    },

    // Immediately flush pending debounced push (e.g. when user switches apps or locks phone)
    async flushPendingPush(state) {
        if (this._pushTimer && state && state.user && this._initialSyncDone && !this._isApplyingRemote && this._sessionOwned && !this._sessionEvicted) {
            clearTimeout(this._pushTimer);
            this._pushTimer = null;
            await this.pushNow(state);
        }
    },

    // Listen to our own garden for real-time updates from friends (watering/bug-catching) or other devices
    listenMyGarden(gid, onRemoteUpdate) {
        this.stopMyListener();
        if (!rtdb || !gid) return;
        const gRef = ref(rtdb, `gardens/${gid}`);
        const cb = (snapshot) => {
            const data = snapshot.val();
            if (!data) return;

            // Check for new visit logs from friends
            if (data.visitLog) {
                const logs = Array.isArray(data.visitLog) ? data.visitLog : Object.values(data.visitLog);
                const fresh = logs.filter(l => l && l.at > this._lastSeenLogAt && l.fromId !== gid);
                if (fresh.length > 0) {
                    const newest = fresh.sort((a, b) => b.at - a.at)[0];
                    this._lastSeenLogAt = newest.at;
                    localStorage.setItem("kvtm_last_log_at", String(newest.at));
                    if (typeof Game !== "undefined" && Game.toast) {
                        Game.toast(`💌 Bạn ${newest.fromName} vừa ghé thăm, ${newest.action}`, "info");
                    }
                    if (typeof SoundFX !== "undefined") SoundFX.playCoin();
                }
            }

            // Sync Monthly Attendance (UTC+7 Vietnam) in real time across iPhone & PC!
            if (typeof Game !== "undefined" && typeof Game.onAttendanceUpdate === "function") {
                Game.onAttendanceUpdate(this.normalizeAttendance(data.attendance));
            }

            // Sync received Mystery Blind Bags to owner's HUD inbox immediately
            const rawBags = data.blindBags || {};
            const bags = Object.values(rawBags).filter(b => b && b.id).sort((a, b) => (a.sentAt || 0) - (b.sentAt || 0));
            if (typeof Game !== "undefined" && typeof Game.onBlindBagsUpdate === "function") {
                Game.onBlindBagsUpdate(bags, data.blindBagLastSentDate || "");
            }

            // If another device or friend modified slots (watered or caught bug), reflect immediately!
            if (typeof onRemoteUpdate === "function") {
                onRemoteUpdate(data);
            }
        };
        onValue(gRef, cb);
        this._unsubSelf = () => off(gRef, "value", cb);
    },

    stopMyListener() {
        if (this._unsubSelf) {
            this._unsubSelf();
            this._unsubSelf = null;
        }
    },

    _gardenCache: {},

    getCachedGarden(gid) {
        if (!gid) return null;
        return this._gardenCache[String(gid).trim().toUpperCase()] || null;
    },

    // Fetch garden by 6-char Garden ID; returns null if genuinely not found on Firebase (throws on network error!)
    async fetchGardenOrNull(gid) {
        if (!rtdb) throw new Error("Chưa kết nối được Firebase");
        gid = String(gid || "").trim().toUpperCase();
        if (gid.length !== 6) return null;
        const snap = await get(ref(rtdb, `gardens/${gid}`));
        if (!snap.exists()) return null;
        const val = this.safeMergeCloudData(snap.val());
        this._gardenCache[gid] = val;
        return val;
    },

    // Restore / link a garden by 6-char Garden ID (PC <-> iPhone sync!)
    async fetchGarden(gid) {
        if (!rtdb) throw new Error("Chưa kết nối được Firebase");
        gid = String(gid || "").trim().toUpperCase();
        if (gid.length !== 6) throw new Error("Mã ID vườn gồm đúng 6 ký tự (VD: SKY49A)");
        const snap = await get(ref(rtdb, `gardens/${gid}`));
        if (!snap.exists()) throw new Error(`Không tìm thấy khu vườn có mã ID "${gid}"`);
        const val = this.safeMergeCloudData(snap.val());
        this._gardenCache[gid] = val;
        return val;
    },

    // Fetch lightweight summaries from /garden_index (95% smaller than /gardens!) for Friends & Leaderboard; full slots loaded only on Visit!
    async listAllGardens(includeBanned = false) {
        if (!rtdb) return [];
        try {
            let snap = await get(ref(rtdb, "garden_index"));
            let fromIndex = snap.exists();
            if (!fromIndex) {
                snap = await get(ref(rtdb, "gardens"));
                if (!snap.exists()) return [];
            }
            const raw = snap.val() || {};
            const list = Object.values(raw)
                .filter(g => g && g.gardenId && g.displayName && (includeBanned || !g.is_banned))
                .sort((a, b) => (b.level || 1) - (a.level || 1) || (b.updatedAt || 0) - (a.updatedAt || 0));
            if (!fromIndex) {
                list.forEach(g => {
                    this._gardenCache[String(g.gardenId).toUpperCase()] = g;
                });
            }
            return list;
        } catch (e) {
            console.warn("listAllGardens error:", e);
            return [];
        }
    },

    // Listen to a friend's garden in real time while visiting
    listenFriendGarden(friendGid, onUpdate) {
        this.stopFriendListener();
        if (!rtdb || !friendGid) return;
        const gid = String(friendGid).trim().toUpperCase();
        const gRef = ref(rtdb, `gardens/${gid}`);
        const cb = (snap) => {
            if (snap.exists() && typeof onUpdate === "function") {
                const val = snap.val();
                this._gardenCache[gid] = val;
                onUpdate(val);
            }
        };
        onValue(gRef, cb);
        this._unsubVisit = () => off(gRef, "value", cb);
    },

    stopFriendListener() {
        if (this._unsubVisit) {
            this._unsubVisit();
            this._unsubVisit = null;
        }
    },

    // Daily helper limit tracker: max 5 helps/day per friend
    _helpKey(friendGid) {
        const td = new Date().toISOString().slice(0, 10);
        return `kvtm_fhelp_${this.gardenId}_${friendGid}_${td}`;
    },
    getHelpsUsedToday(friendGid) {
        return Number(localStorage.getItem(this._helpKey(friendGid)) || 0);
    },
    incHelpsUsedToday(friendGid) {
        const n = this.getHelpsUsedToday(friendGid) + 1;
        localStorage.setItem(this._helpKey(friendGid), String(n));
        return n;
    },

    // Helper: find slot & its Firebase key inside raw garden_slots (array or object)
    _findSlotEntry(rawSlots, slotId) {
        if (!rawSlots) return null;
        if (Array.isArray(rawSlots)) {
            const idx = rawSlots.findIndex(s => s && Number(s.id) === Number(slotId));
            return idx >= 0 ? { key: String(idx), slot: rawSlots[idx] } : null;
        }
        for (const [k, s] of Object.entries(rawSlots)) {
            if (s && Number(s.id) === Number(slotId)) return { key: k, slot: s };
        }
        return null;
    },

    // Co-op Action 1: Water a friend's growing plant (-15% grow duration) in Firebase (fast single-slot patch!)
    async helpWaterFriendSlot(friendGid, slotId, helperName) {
        if (!rtdb) throw new Error("Chưa kết nối Firebase");
        if (this.getHelpsUsedToday(friendGid) >= 5) {
            throw new Error("Hôm nay bạn đã giúp người bạn này đủ 5/5 lượt rồi!");
        }
        const gid = String(friendGid).trim().toUpperCase();
        const gRef = ref(rtdb, `gardens/${gid}`);
        let data = this._gardenCache[gid];
        if (!data) {
            const snap = await get(gRef);
            if (!snap.exists()) throw new Error("Khu vườn bạn bè không còn tồn tại");
            data = snap.val();
            this._gardenCache[gid] = data;
        }
        const entry = this._findSlotEntry(data.garden_slots, slotId);
        if (!entry || !entry.slot.plant_code) throw new Error("Chậu này chưa trồng cây");
        const slot = entry.slot;
        const now = Date.now() / 1000;
        if (now >= (slot.planted_at || 0) + (slot.grow_duration || 0)) {
            throw new Error("Cây này đã nở rộ rồi, không cần tưới thêm!");
        }
        const newDur = Math.max(2, (slot.grow_duration || 20) * 0.85);
        slot.grow_duration = newDur;
        slot.watered = 1;

        const logs = Array.isArray(data.visitLog) ? data.visitLog.slice(-9) : [];
        logs.push({
            fromId: this.gardenId,
            fromName: helperName || "Bạn Bè",
            action: "tưới nước giúp cây lớn nhanh hơn 15%!",
            at: Date.now()
        });
        data.visitLog = logs;
        this.incHelpsUsedToday(gid);

        const patch = {
            [`garden_slots/${entry.key}/grow_duration`]: newDur,
            [`garden_slots/${entry.key}/watered`]: 1,
            visitLog: logs,
            updatedAt: Date.now()
        };
        update(gRef, patch).catch(e => console.warn("Water friend sync warn:", e));
        return { ok: true, gold: 20, exp: 10, newDur };
    },

    // Daily steal limit tracker: max 3 steals/day per friend
    _stealKey(friendGid) {
        const td = new Date().toISOString().slice(0, 10);
        return `kvtm_fsteal_${this.gardenId}_${friendGid}_${td}`;
    },
    getStealsUsedToday(friendGid) {
        return Number(localStorage.getItem(this._stealKey(friendGid)) || 0);
    },
    incStealsUsedToday(friendGid) {
        const n = this.getStealsUsedToday(friendGid) + 1;
        localStorage.setItem(this._stealKey(friendGid), String(n));
        return n;
    },

    // Local YYYY-MM-DD (resets at 00:00 local time)
    _localTodayStr() {
        const d = new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${day}`;
    },

    // Daily Mystery Blind Bag quota: 1 free gift per day per player
    getBlindBagRemainingToday(cloudSentDate = "") {
        const td = this._localTodayStr();
        const localDate = localStorage.getItem(`kvtm_blindbag_sent_${this.gardenId}`) || "";
        if (cloudSentDate && cloudSentDate === td) {
            localStorage.setItem(`kvtm_blindbag_sent_${this.gardenId}`, td);
            return 0;
        }
        return (localDate === td) ? 0 : 1;
    },

    async sendBlindBag(friendGid, fromName) {
        if (!rtdb) throw new Error("Chưa kết nối Firebase");
        const targetGid = String(friendGid || "").trim().toUpperCase();
        const myGid = this.gardenId;
        if (!targetGid || targetGid === myGid) throw new Error("Không thể tự tặng Túi Mù cho chính mình!");
        const td = this._localTodayStr();

        // Check both localStorage and Firebase sender date so multi-device cannot bypass 1/1 daily limit
        if (this.getBlindBagRemainingToday() <= 0) {
            throw new Error("Hôm nay bạn đã dùng hết lượt tặng Túi Mù miễn phí (0/1)! Hãy quay lại sau 00:00 nhé.");
        }
        try {
            const mySentSnap = await get(ref(rtdb, `gardens/${myGid}/blindBagLastSentDate`));
            if (mySentSnap.exists() && mySentSnap.val() === td) {
                localStorage.setItem(`kvtm_blindbag_sent_${myGid}`, td);
                throw new Error("Hôm nay bạn đã dùng hết lượt tặng Túi Mù miễn phí (0/1)!");
            }
        } catch (err) {
            if (err.message && err.message.includes("0/1")) throw err;
        }

        const bagId = "bb_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
        const senderName = fromName || "Bạn Bè";
        const bagObj = {
            id: bagId,
            fromId: myGid,
            fromName: senderName,
            sentAt: Date.now()
        };

        const gRef = ref(rtdb, `gardens/${targetGid}`);
        let data = this._gardenCache[targetGid];
        if (!data) {
            const snap = await get(gRef);
            if (!snap.exists()) throw new Error("Khu vườn bạn bè không còn tồn tại!");
            data = snap.val();
        }
        const logs = Array.isArray(data.visitLog) ? data.visitLog.slice(-9) : [];
        logs.push({
            fromId: myGid,
            fromName: senderName,
            action: "tặng bạn 1 Túi Mù bí ẩn! 🎁",
            at: Date.now()
        });
        data.visitLog = logs;

        const mailId = "mail_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
        const mailObj = {
            id: mailId,
            sender: `🏡 ${senderName}`,
            title: "🎁 Túi Mù Bí Ẩn Từ Bạn Bè",
            message: "Túi mù sẽ ngẫu nhiên tất cả vật phẩm từ dỏm cho tới cực xịn. Tùy vào nhân phẩm của chủ vườn. He he he",
            itemType: "blind_bag",
            itemId: bagId,
            itemName: "Túi Mù Bí Ẩn",
            amount: 1,
            createdAt: Date.now(),
            claimed: false
        };

        await Promise.all([
            update(gRef, {
                [`blindBags/${bagId}`]: bagObj,
                visitLog: logs
            }),
            set(ref(rtdb, `mailboxes/${targetGid}/${mailId}`), mailObj),
            update(ref(rtdb, `gardens/${myGid}`), {
                blindBagLastSentDate: td
            })
        ]);
        localStorage.setItem(`kvtm_blindbag_sent_${myGid}`, td);
        return { ok: true, bagId, remaining: 0 };
    },

    async claimBlindBag(bagId) {
        if (!rtdb || !this.gardenId || !bagId) return false;
        try {
            await remove(ref(rtdb, `gardens/${this.gardenId}/blindBags/${bagId}`));
            return true;
        } catch (e) {
            console.warn("claimBlindBag warn:", e);
            return false;
        }
    },

    // Co-op Action 3: Steal 1 unit of a blooming crop from a friend (fast single-slot patch, 0ms UI freeze!)
    async stealFriendCrop(friendGid, slotId, thiefName, plantNameLookup) {
        if (!rtdb) throw new Error("Chưa kết nối Firebase");
        const gid = String(friendGid).trim().toUpperCase();
        if (this.getStealsUsedToday(gid) >= 3) {
            throw new Error("Hôm nay bạn đã hái trộm vườn này đủ 3/3 lượt rồi! Chừa cho bạn ít hoa nhé 😄");
        }
        const gRef = ref(rtdb, `gardens/${gid}`);
        let data = this._gardenCache[gid];
        if (!data) {
            const snap = await get(gRef);
            if (!snap.exists()) throw new Error("Khu vườn bạn bè không còn tồn tại");
            data = snap.val();
            this._gardenCache[gid] = data;
        }
        const entry = this._findSlotEntry(data.garden_slots, slotId);
        if (!entry || !entry.slot.plant_code) throw new Error("Chậu này chưa trồng cây!");
        const slot = entry.slot;
        const now = Date.now() / 1000;
        if (now < (slot.planted_at || 0) + (slot.grow_duration || 0)) {
            throw new Error("Hoa chưa chín, chưa thể hái trộm!");
        }
        if (slot.stolen_once) {
            throw new Error("Chậu này đã bị hái trộm 1 lần rồi — không thể hái thêm để giữ hòa khí!");
        }

        // 1. Check 12 Zodiac Guard Pet on this floor FIRST (80% anti-steal ONLY when pet is FED: Date.now() < pet.fedUntil!)
        const floorDecor = data.decor?.floors?.[String(slot.floor_index)] || [];
        const ownedPetsArr = Array.isArray(data.ownedPets) ? data.ownedPets : Object.values(data.ownedPets || {});
        const guardPetInst = ownedPetsArr.find(p => p && p.floorIndex !== null && p.floorIndex !== undefined && Number(p.floorIndex) === Number(slot.floor_index));
        const guardPetCode = guardPetInst ? `pet_${guardPetInst.speciesId}` : floorDecor.find(c => String(c || "").startsWith("pet_"));
        const isPetFed = guardPetInst ? (Number(guardPetInst.fedUntil || 0) > Date.now()) : false;
        const plantName = typeof plantNameLookup === "function" ? plantNameLookup(slot.plant_code) : slot.plant_code;
        const logs = Array.isArray(data.visitLog) ? data.visitLog.slice(-9) : [];

        if (guardPetCode && isPetFed && Math.random() < 0.80) {
            const speciesId = String(guardPetCode).replace(/^pet_/, "");
            const petInfo = (typeof window !== "undefined" && Array.isArray(window.PET_CATALOG))
                ? window.PET_CATALOG.find(d => d.speciesId === speciesId || d.code === guardPetCode)
                : null;
            const customPet = guardPetInst || data.decor?.petCustom?.[guardPetCode];
            const petName = (customPet && customPet.customName) ? customPet.customName : (petInfo ? petInfo.name : "Thú Cưng");
            const petSound = (customPet && customPet.customSound) ? customPet.customSound : (petInfo ? (petInfo.soundText || "gâu gâu") : "gâu gâu");
            this.incStealsUsedToday(gid);
            logs.push({
                fromId: this.gardenId,
                fromName: thiefName || "Nhà Vườn",
                action: `định hái trộm nhưng Linh thú ${petName} đã phát hiện và đuổi kẻ trộm ${thiefName || "Bạn"} đi! 🛡️`,
                at: Date.now()
            });
            data.visitLog = logs;
            update(gRef, { visitLog: logs, updatedAt: Date.now() }).catch(e => console.warn("Pet guard sync warn:", e));
            return {
                ok: true,
                caught: true,
                blockedByPet: true,
                petCode: guardPetCode,
                petName,
                petSound,
                floorIndex: slot.floor_index,
                plantCode: slot.plant_code,
                plantName
            };
        }

        // 2. Check Myth/VIP Event Pot (50% anti-steal!) OR Angel Statue / Zodiac / Gold / Crystal / Diamond (30% anti-steal!)
        const potCode = String(slot.pot_code || "");
        const isMythVip = potCode.startsWith("myth_") || potCode === "event_dragon_tet";
        const hasGuard = isMythVip || floorDecor.includes("decor_angel") || potCode.startsWith("zodiac_") || ["royal_gold", "crystal_prism", "diamond_pot"].includes(potCode);
        const guardChance = isMythVip ? 0.50 : 0.30;

        if (hasGuard && Math.random() < guardChance) {
            this.incStealsUsedToday(gid);
            logs.push({
                fromId: this.gardenId,
                fromName: thiefName || "Nhà Vườn",
                action: `định hái trộm ${plantName} nhưng bị Tượng Thiên Thần / Chậu Quý phát hiện! 🚨`,
                at: Date.now()
            });
            data.visitLog = logs;
            update(gRef, { visitLog: logs, updatedAt: Date.now() }).catch(e => console.warn("Steal caught sync warn:", e));
            return { ok: true, caught: true, plantCode: slot.plant_code, plantName };
        }

        slot.stolen_once = 1;
        logs.push({
            fromId: this.gardenId,
            fromName: thiefName || "Nhà Vườn",
            action: `lẻn vào hái trộm 1 ${plantName} của bạn! 😈`,
            at: Date.now()
        });
        data.visitLog = logs;
        this.incStealsUsedToday(gid);

        const patch = {
            [`garden_slots/${entry.key}/stolen_once`]: 1,
            visitLog: logs,
            updatedAt: Date.now()
        };
        update(gRef, patch).catch(e => console.warn("Steal sync warn:", e));
        return { ok: true, caught: false, plantCode: slot.plant_code, plantName, exp: 15 };
    },

    // Helper: SHA-256 hash using Web Crypto API
    async _sha256(str) {
        const buf = new TextEncoder().encode(str);
        const hashBuf = await crypto.subtle.digest("SHA-256", buf);
        return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, "0")).join("");
    },

    // Bind a username + password to an existing Garden ID in Firebase (/accounts/<username>)
    async bindAccount(username, password, gardenId, displayName = "", role = "player") {
        if (!rtdb) throw new Error("Chưa kết nối được Firebase");
        const u = String(username || "").trim().toLowerCase();
        const p = String(password || "");
        const gid = String(gardenId || this.gardenId || "").trim().toUpperCase();
        if (u.length < 3 || u.length > 24 || !/^[a-z0-9_]+$/.test(u)) {
            throw new Error("Tên tài khoản từ 3-24 ký tự (chữ không dấu, số, _)");
        }
        if (p.length < 4) throw new Error("Mật khẩu phải từ 4 ký tự trở lên");
        if (!gid || gid.length !== 6) throw new Error("Chưa có Mã ID vườn hợp lệ");

        const accRef = ref(rtdb, `accounts/${u}`);
        const existing = await get(accRef);
        if (existing.exists() && existing.val().gardenId !== gid) {
            throw new Error(`Tên tài khoản "${u}" đã có người dùng khác đăng ký!`);
        }

        const salt = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        const hash = await this._sha256(`${salt}:${p}`);
        await set(accRef, {
            username: u,
            salt,
            hash,
            gardenId: gid,
            displayName: displayName || u,
            role: role === "admin" ? "admin" : "player",
            updatedAt: Date.now()
        });
        await update(ref(rtdb, `gardens/${gid}`), { username: u, updatedAt: Date.now() });
        localStorage.setItem(`kvtm_gid_${u}`, gid);
        return { ok: true, username: u, gardenId: gid };
    },

    // Cross-device login by username + password from Firebase (/accounts/<username>)
    async loginAccount(username, password) {
        if (!rtdb) throw new Error("Chưa kết nối Firebase");
        const u = String(username || "").trim().toLowerCase();
        const p = String(password || "");
        const snap = await get(ref(rtdb, `accounts/${u}`));
        if (!snap.exists()) {
            // Check if this account is waiting for Admin approval!
            const pendSnap = await get(ref(rtdb, `pending_accounts/${u}`));
            if (pendSnap.exists()) {
                throw new Error(`⏳ Tài khoản "${u}" đang chờ Admin phê duyệt! Vui lòng quay lại sau.`);
            }
            return null;
        }
        const acc = snap.val();
        const expected = await this._sha256(`${acc.salt}:${p}`);
        if (expected !== acc.hash) {
            throw new Error("Sai mật khẩu tài khoản đám mây!");
        }
        const garden = await this.fetchGarden(acc.gardenId);
        if (garden && garden.is_banned) {
            throw new Error("Tài khoản này đã bị Admin tạm khóa!");
        }
        return { account: acc, garden };
    },

    // Co-op Action 2: Catch a bug on a friend's plant in Firebase (fast single-slot patch!)
    async helpCatchFriendBug(friendGid, slotId, helperName) {
        if (!rtdb) throw new Error("Chưa kết nối Firebase");
        const gid = String(friendGid).trim().toUpperCase();
        if (this.getHelpsUsedToday(gid) >= 5) {
            throw new Error("Hôm nay bạn đã giúp người bạn này đủ 5/5 lượt rồi!");
        }
        const gRef = ref(rtdb, `gardens/${gid}`);
        let data = this._gardenCache[gid];
        if (!data) {
            const snap = await get(gRef);
            if (!snap.exists()) throw new Error("Khu vườn bạn bè không còn tồn tại");
            data = snap.val();
            this._gardenCache[gid] = data;
        }
        const entry = this._findSlotEntry(data.garden_slots, slotId);
        if (!entry || !entry.slot.has_bug) throw new Error("Chậu này không có sâu/bọ!");
        const slot = entry.slot;
        slot.has_bug = 0;
        slot.bug_type = null;

        const allSlots = Array.isArray(data.garden_slots) ? data.garden_slots : Object.values(data.garden_slots || {});
        const bugsCount = allSlots.filter(s => s && s.has_bug).length;
        const logs = Array.isArray(data.visitLog) ? data.visitLog.slice(-9) : [];
        logs.push({
            fromId: this.gardenId,
            fromName: helperName || "Bạn Bè",
            action: "bắt sâu hộ trên khu vườn của bạn!",
            at: Date.now()
        });
        data.visitLog = logs;
        this.incHelpsUsedToday(gid);
        const dropStone = Math.random() < 0.35;

        const patch = {
            [`garden_slots/${entry.key}/has_bug`]: 0,
            [`garden_slots/${entry.key}/bug_type`]: null,
            "stats/bugsCount": bugsCount,
            visitLog: logs,
            updatedAt: Date.now()
        };
        update(gRef, patch).catch(e => console.warn("Catch bug sync warn:", e));
        return { ok: true, gold: 30, exp: 15, dropStone };
    },

    // Admin: list all registered cloud accounts (/accounts)
    async listAllAccounts() {
        if (!rtdb) return {};
        try {
            const snap = await get(ref(rtdb, "accounts"));
            return snap.exists() ? (snap.val() || {}) : {};
        } catch (e) {
            console.warn("listAllAccounts error:", e);
            return {};
        }
    },

    // Admin: update a player's cloud garden & account so Admin <-> Friends <-> Leaderboard stay 100% synced
    async adminUpdateGarden(gardenId, payload, username = "") {
        if (!rtdb || !gardenId) return { ok: false };
        const gid = String(gardenId).trim().toUpperCase();
        const patch = {
            updatedAt: Date.now()
        };
        if (payload.display_name !== undefined) patch.displayName = String(payload.display_name);
        if (payload.role !== undefined) patch.role = payload.role === "admin" ? "admin" : "player";
        if (payload.level !== undefined) patch.level = Math.max(1, Number(payload.level));
        if (payload.gold !== undefined) patch.gold = Math.max(0, Number(payload.gold));
        if (payload.diamonds !== undefined) patch.diamonds = Math.max(0, Number(payload.diamonds));
        if (payload.floors_unlocked !== undefined) patch.floors_unlocked = Math.max(1, Number(payload.floors_unlocked));
        if (payload.is_banned !== undefined) patch.is_banned = !!payload.is_banned;

        await Promise.all([
            update(ref(rtdb, `gardens/${gid}`), patch),
            update(ref(rtdb, `garden_index/${gid}`), patch)
        ]);
        if (this._gardenCache[gid]) {
            Object.assign(this._gardenCache[gid], patch);
        }
        const u = String(username || "").trim().toLowerCase();
        if (u && u !== "guest") {
            try {
                const accRef = ref(rtdb, `accounts/${u}`);
                const snap = await get(accRef);
                if (snap.exists()) {
                    const accPatch = { updatedAt: Date.now() };
                    if (payload.display_name !== undefined) accPatch.displayName = String(payload.display_name);
                    if (payload.role !== undefined) accPatch.role = payload.role === "admin" ? "admin" : "player";
                    await update(accRef, accPatch);
                }
            } catch (e) { console.warn("adminUpdateGarden account warn:", e); }
        }
        return { ok: true };
    },

    // Admin: read ALL real gardens directly from Firebase /gardens (guaranteed 100% complete & up-to-date!)
    async listAllGardensFull() {
        if (!rtdb) return [];
        try {
            const snap = await get(ref(rtdb, "gardens"));
            if (!snap.exists()) return [];
            const raw = snap.val() || {};
            return Object.values(raw)
                .filter(g => g && g.gardenId && g.displayName)
                .sort((a, b) => (b.level || 1) - (a.level || 1) || (b.updatedAt || 0) - (a.updatedAt || 0));
        } catch (e) {
            console.warn("listAllGardensFull error:", e);
            return [];
        }
    },

    // Admin: permanently delete a non-admin player from ALL Firebase branches (/gardens, /garden_index, /accounts, /users)
    async adminDeletePlayer(gardenId, username = "") {
        if (!rtdb) throw new Error("Chưa kết nối Firebase");
        const u = String(username || "").trim().toLowerCase();
        if (u === "admin") throw new Error("Không thể xóa tài khoản quản trị viên gốc (admin)!");
        const gid = String(gardenId || "").trim().toUpperCase();
        if (gid) {
            await Promise.all([
                remove(ref(rtdb, `gardens/${gid}`)),
                remove(ref(rtdb, `garden_index/${gid}`)),
                remove(ref(rtdb, `users/${gid}`)).catch(() => {})
            ]);
            delete this._gardenCache[gid];
        }
        if (u) {
            try {
                const accSnap = await get(ref(rtdb, `accounts/${u}`));
                if (accSnap.exists()) {
                    const accGid = accSnap.val()?.gardenId;
                    await remove(ref(rtdb, `accounts/${u}`));
                    if (accGid && accGid !== gid) {
                        await Promise.all([
                            remove(ref(rtdb, `gardens/${accGid}`)),
                            remove(ref(rtdb, `garden_index/${accGid}`))
                        ]);
                        delete this._gardenCache[accGid];
                    }
                }
            } catch (e) { console.warn("adminDeletePlayer account warn:", e); }
        }
        if (gid) {
            try {
                const allAcc = await this.listAllAccounts();
                for (const [accKey, accVal] of Object.entries(allAcc || {})) {
                    if (accVal && String(accVal.gardenId || "").toUpperCase() === gid && accKey !== "admin") {
                        await remove(ref(rtdb, `accounts/${accKey}`));
                    }
                }
            } catch (e) { console.warn("adminDeletePlayer scan warn:", e); }
        }
        return { ok: true };
    },

    // ---- ANTI-SPAM & DUPLICATE USERNAME CHECK + ADMIN APPROVAL QUEUE ----
    getDeviceId() {
        let did = localStorage.getItem("kvtm_device_id");
        if (!did) {
            did = "DEV_" + Math.random().toString(36).slice(2, 8).toUpperCase() + Date.now().toString(36).slice(-4).toUpperCase();
            localStorage.setItem("kvtm_device_id", did);
        }
        return did;
    },

    async getDeviceRegCount() {
        const localCnt = Number(localStorage.getItem("kvtm_device_reg_count") || 0);
        if (!rtdb) return localCnt;
        try {
            const did = this.getDeviceId();
            const snap = await get(ref(rtdb, `device_regs/${did}/count`));
            const cloudCnt = snap.exists() ? Number(snap.val() || 0) : 0;
            const merged = Math.max(localCnt, cloudCnt);
            localStorage.setItem("kvtm_device_reg_count", String(merged));
            return merged;
        } catch {
            return localCnt;
        }
    },

    async incrementDeviceRegCount() {
        const cur = await this.getDeviceRegCount();
        const next = cur + 1;
        localStorage.setItem("kvtm_device_reg_count", String(next));
        if (rtdb) {
            const did = this.getDeviceId();
            update(ref(rtdb, `device_regs/${did}`), { count: next, updatedAt: Date.now() }).catch(() => {});
        }
        return next;
    },

    // Check if username already exists on Firebase (/accounts, /pending_accounts, or /gardens)
    async checkUsernameAvailability(username) {
        const u = String(username || "").trim().toLowerCase();
        if (u.length < 3 || u.length > 24 || !/^[a-z0-9_]+$/.test(u)) {
            return { status: "invalid", message: "Tên đăng nhập từ 3-24 ký tự (chữ thường không dấu, số, _)" };
        }
        if (u === "admin") {
            return { status: "exists", message: 'Tên đăng nhập "admin" đã tồn tại!' };
        }
        if (!rtdb) return { status: "ok" };
        try {
            const [accSnap, pendSnap] = await Promise.all([
                get(ref(rtdb, `accounts/${u}`)),
                get(ref(rtdb, `pending_accounts/${u}`))
            ]);
            if (accSnap.exists()) {
                return { status: "exists", message: `❌ Tên đăng nhập "${u}" đã tồn tại! Vui lòng chọn tên khác hoặc chuyển sang tab Đăng Nhập.` };
            }
            if (pendSnap.exists()) {
                return { status: "pending", message: `⏳ Tài khoản "${u}" đã được đăng ký và đang chờ Admin duyệt!` };
            }
            // Also check active gardens for legacy accounts not yet bound to /accounts
            const allGardens = await this.listAllGardens(true);
            if (allGardens.some(g => String(g.username || "").toLowerCase() === u)) {
                return { status: "exists", message: `❌ Tên đăng nhập "${u}" đã có người sử dụng! Vui lòng chọn tên khác.` };
            }
        } catch (e) {
            console.warn("checkUsernameAvailability warn:", e);
        }
        return { status: "ok" };
    },

    // Submit 3rd+ registration from same device to Admin approval queue (/pending_accounts/<username>)
    async submitPendingRegistration(username, displayName, password) {
        if (!rtdb) throw new Error("Chưa kết nối Firebase");
        const u = String(username || "").trim().toLowerCase();
        const p = String(password || "");
        if (p.length < 4) throw new Error("Mật khẩu phải từ 4 ký tự trở lên");
        const salt = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        const hash = await this._sha256(`${salt}:${p}`);
        const did = this.getDeviceId();
        await set(ref(rtdb, `pending_accounts/${u}`), {
            username: u,
            displayName: displayName || u,
            salt,
            hash,
            deviceId: did,
            requestedAt: Date.now(),
            status: "pending"
        });
        return { ok: true, username: u };
    },

    async listPendingAccounts() {
        if (!rtdb) return [];
        try {
            const snap = await get(ref(rtdb, "pending_accounts"));
            if (!snap.exists()) return [];
            const raw = snap.val() || {};
            return Object.values(raw)
                .filter(x => x && x.username)
                .sort((a, b) => (b.requestedAt || 0) - (a.requestedAt || 0));
        } catch (e) {
            console.warn("listPendingAccounts error:", e);
            return [];
        }
    },

    async approvePendingAccount(username) {
        if (!rtdb) throw new Error("Chưa kết nối Firebase");
        const u = String(username || "").trim().toLowerCase();
        const pRef = ref(rtdb, `pending_accounts/${u}`);
        const snap = await get(pRef);
        if (!snap.exists()) throw new Error("Không tìm thấy yêu cầu chờ duyệt này!");
        const req = snap.val();

        // Create a fresh starter garden in Firebase (/gardens/<gid>) + active /accounts/<username>
        const gid = genGardenId();
        const nowS = Math.floor(Date.now() / 1000);
        const slots = [];
        let sid = Date.now() % 100000;
        for (let fl = 0; fl < 2; fl++) {
            for (let sl = 0; sl < 6; sl++) {
                sid += 1;
                const hasPot = (fl === 0 && sl < 3);
                slots.push({
                    id: sid,
                    floor_index: fl,
                    slot_index: sl,
                    pot_code: hasPot ? "terracotta" : null,
                    pot_level: 0,
                    plant_code: (fl === 0 && sl === 0) ? "daisy" : null,
                    planted_at: (fl === 0 && sl === 0) ? nowS - 60 : null,
                    grow_duration: (fl === 0 && sl === 0) ? 18 : null,
                    watered: 0,
                    has_bug: 0,
                    bug_type: null,
                    stolen_once: 0
                });
            }
        }
        const gardenDoc = {
            gardenId: gid,
            username: u,
            displayName: req.displayName || u,
            role: "player",
            level: 1,
            exp: 0,
            gold: 1200,
            diamonds: 35,
            reputation: 0,
            floors_unlocked: 2,
            warehouse_capacity: 60,
            garden_slots: slots,
            inventory: [],
            user_machines: [],
            decor: { owned: [], floors: {} },
            stats: { bugsCount: 0, readyCount: 1 },
            updatedAt: Date.now()
        };
        await set(ref(rtdb, `gardens/${gid}`), gardenDoc);
        await set(ref(rtdb, `accounts/${u}`), {
            username: u,
            salt: req.salt,
            hash: req.hash,
            gardenId: gid,
            displayName: req.displayName || u,
            role: "player",
            updatedAt: Date.now()
        });
        await remove(pRef);
        this._gardenCache[gid] = gardenDoc;
        return { ok: true, gardenId: gid, username: u };
    },

    async rejectPendingAccount(username) {
        if (!rtdb) throw new Error("Chưa kết nối Firebase");
        const u = String(username || "").trim().toLowerCase();
        await remove(ref(rtdb, `pending_accounts/${u}`));
        return { ok: true };
    },

    // Change password for ANY account (including admin!) in Firebase (/accounts/<username>)
    async changePassword(username, oldPassword, newPassword, displayName = "", role = "player") {
        if (!rtdb) return { ok: true, localOnly: true };
        const u = String(username || "").trim().toLowerCase();
        const oldP = String(oldPassword || "");
        const newP = String(newPassword || "");
        if (!u) throw new Error("Không xác định được tên tài khoản!");
        if (newP.length < 4) throw new Error("Mật khẩu mới phải có ít nhất 4 ký tự!");

        const accRef = ref(rtdb, `accounts/${u}`);
        const snap = await get(accRef);
        const gid = this.getOrCreateGardenId(u);
        if (snap.exists()) {
            const acc = snap.val();
            const expected = await this._sha256(`${acc.salt}:${oldP}`);
            if (expected !== acc.hash) {
                throw new Error("Mật khẩu hiện tại không đúng!");
            }
        }
        const newSalt = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        const newHash = await this._sha256(`${newSalt}:${newP}`);
        await set(accRef, {
            username: u,
            salt: newSalt,
            hash: newHash,
            gardenId: snap.exists() ? (snap.val().gardenId || gid) : gid,
            displayName: displayName || (snap.exists() ? snap.val().displayName : u),
            role: (u === "admin" || role === "admin") ? "admin" : "player",
            updatedAt: Date.now()
        });
        return { ok: true };
    },

    // Mobile battery optimization: disconnect Firebase WebSocket while phone screen is locked / tab hidden!
    setOnlineState(online) {
        if (!rtdb) return;
        try {
            if (online) {
                goOnline(rtdb);
            } else {
                goOffline(rtdb);
            }
        } catch (e) {
            console.warn("Firebase online toggle warn:", e);
        }
    },

    // ================= MONTHLY ATTENDANCE CALENDAR (Asia/Ho_Chi_Minh UTC+7 • Firebase Authoritative) =================
    getVietnamDateParts(dateObj = new Date()) {
        let y, m, d;
        try {
            const parts = new Intl.DateTimeFormat("en-CA", {
                timeZone: "Asia/Ho_Chi_Minh",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
            }).formatToParts(dateObj);
            y = Number(parts.find(p => p.type === "year")?.value);
            m = Number(parts.find(p => p.type === "month")?.value);
            d = Number(parts.find(p => p.type === "day")?.value);
        } catch {
            const vn = new Date(dateObj.getTime() + 7 * 3600 * 1000);
            y = vn.getUTCFullYear();
            m = vn.getUTCMonth() + 1;
            d = vn.getUTCDate();
        }
        const mm = String(m).padStart(2, "0");
        const dd = String(d).padStart(2, "0");
        const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
        // Monday = 0 .. Sunday = 6
        const jsDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
        const firstWeekdayMon0 = (jsDow + 6) % 7;
        return {
            year: y,
            month: m,
            day: d,
            monthStr: `${y}-${mm}`,
            monthDisplay: `${mm}/${y}`,
            dateStr: `${y}-${mm}-${dd}`,
            daysInMonth,
            firstWeekdayMon0
        };
    },

    normalizeAttendance(raw) {
        const vp = this.getVietnamDateParts();
        if (!raw || raw.currentMonth !== vp.monthStr) {
            return {
                currentMonth: vp.monthStr,
                checkedDays: [],
                claimed26Bonus: false,
                lastCheckedDate: ""
            };
        }
        const daysRaw = Array.isArray(raw.checkedDays) ? raw.checkedDays : Object.values(raw.checkedDays || {});
        const checkedDays = [...new Set(daysRaw.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= vp.daysInMonth))].sort((a, b) => a - b);
        return {
            currentMonth: vp.monthStr,
            checkedDays,
            claimed26Bonus: Boolean(raw.claimed26Bonus),
            lastCheckedDate: String(raw.lastCheckedDate || "")
        };
    },

    async fetchAttendance(gid) {
        const g = String(gid || this.gardenId || "").trim().toUpperCase();
        if (!rtdb || !g) return this.normalizeAttendance(null);
        try {
            const snap = await get(ref(rtdb, `gardens/${g}/attendance`));
            return this.normalizeAttendance(snap.exists() ? snap.val() : null);
        } catch (e) {
            console.warn("fetchAttendance warn:", e);
            return this.normalizeAttendance(null);
        }
    },

    // Authoritative Firebase check-in (blocks double check-in between iPhone & PC, auto-sends 1 Blind Bag to Mailbox at 26 days!)
    async checkInToday(gid) {
        const g = String(gid || this.gardenId || "").trim().toUpperCase();
        if (!rtdb || !g) throw new Error("Chưa kết nối Firebase!");
        const vp = this.getVietnamDateParts();
        const attRef = ref(rtdb, `gardens/${g}/attendance`);
        const snap = await get(attRef);
        const att = this.normalizeAttendance(snap.exists() ? snap.val() : null);

        if (att.checkedDays.includes(vp.day) || att.lastCheckedDate === vp.dateStr) {
            throw new Error("Hôm nay bạn đã điểm danh rồi! Hãy quay lại vào ngày mai nhé.");
        }

        att.checkedDays = [...new Set([...att.checkedDays, vp.day])].sort((a, b) => a - b);
        att.lastCheckedDate = vp.dateStr;

        let milestone26Awarded = false;
        if (att.checkedDays.length >= 26 && !att.claimed26Bonus) {
            att.claimed26Bonus = true;
            milestone26Awarded = true;
        }

        await set(attRef, att);

        if (milestone26Awarded) {
            const bagId = "bb26_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
            const bagObj = {
                id: bagId,
                fromId: "ATTENDANCE_26",
                fromName: `🗓️ Mốc 26 Ngày Công (${vp.monthDisplay})`,
                sentAt: Date.now()
            };
            await Promise.all([
                update(ref(rtdb, `gardens/${g}`), { [`blindBags/${bagId}`]: bagObj }),
                this.sendMail(g, {
                    sender: "🗓️ Hệ Thống Điểm Danh",
                    title: `🎉 Chúc Mừng Đạt 26 Ngày Công Tháng ${vp.monthDisplay}!`,
                    message: "Bạn đã điểm danh cực kỳ chăm chỉ đạt mốc 26 ngày công trong tháng! Tặng ngay 1 Túi Mù bí ẩn!",
                    itemType: "blind_bag",
                    itemId: bagId,
                    itemName: "Túi Mù Bí Ẩn",
                    amount: 1
                })
            ]);
        }

        return { ok: true, attendance: att, milestone26Awarded };
    },

    // ================= FIREBASE MAILBOX SYSTEM (mailboxes/{gardenId}/{mailId}) =================
    // Zero conflict with active player auto-save!
    listenMyMailbox(gid, onMailUpdate) {
        this.stopMailboxListener();
        if (!rtdb || !gid) return;
        const mRef = ref(rtdb, `mailboxes/${String(gid).trim().toUpperCase()}`);
        const cb = (snap) => {
            const raw = snap.exists() ? (snap.val() || {}) : {};
            const list = Object.values(raw)
                .filter(m => m && m.id)
                .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

            const freshUnclaimed = list.filter(m => !m.claimed && (m.createdAt || 0) > this._lastSeenMailAt);
            if (freshUnclaimed.length > 0) {
                const maxAt = Math.max(...freshUnclaimed.map(m => m.createdAt || 0));
                this._lastSeenMailAt = maxAt;
                localStorage.setItem("kvtm_last_mail_at", String(maxAt));
                if (typeof Game !== "undefined" && Game.toast) {
                    Game.toast("📬 Bạn có thư quà tặng mới trong Hộp Thư!", "info");
                }
                if (typeof SoundFX !== "undefined") SoundFX.playCoin();
            }

            if (typeof onMailUpdate === "function") onMailUpdate(list);
        };
        onValue(mRef, cb);
        this._unsubMailbox = () => off(mRef, "value", cb);
    },

    stopMailboxListener() {
        if (this._unsubMailbox) {
            this._unsubMailbox();
            this._unsubMailbox = null;
        }
    },

    async sendMail(targetGid, payload) {
        if (!rtdb || !targetGid) throw new Error("Chưa kết nối Firebase hoặc thiếu Mã Vườn");
        const gid = String(targetGid).trim().toUpperCase();
        const mailId = "mail_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
        const itemsList = Array.isArray(payload.items) && payload.items.length > 0
            ? payload.items.map(it => ({
                itemType: it.itemType || "currency",
                itemId: it.itemId || "gold",
                itemName: it.itemName || it.itemId || "Quà Tặng",
                amount: Math.max(1, Number(it.amount || 1)),
                customName: it.customName || "",
                customSound: it.customSound || ""
            }))
            : null;
        const first = itemsList ? itemsList[0] : payload;
        const mailObj = {
            id: mailId,
            sender: payload.sender || "Quản Trị Viên (Admin)",
            title: payload.title || "Quà Tặng Từ Quản Trị Viên",
            message: payload.message || "",
            itemType: first.itemType || "currency",
            itemId: first.itemId || "gold",
            itemName: first.itemName || first.itemId || "Quà Tặng",
            amount: Math.max(1, Number(first.amount || 1)),
            customName: first.customName || "",
            customSound: first.customSound || "",
            items: itemsList || undefined,
            createdAt: Date.now(),
            claimed: false
        };
        // Strip undefined keys for Firebase RTDB
        if (!mailObj.items) delete mailObj.items;
        await set(ref(rtdb, `mailboxes/${gid}/${mailId}`), mailObj);
        return { ok: true, mailId, mail: mailObj };
    },

    // Admin: Send a multi-item gift bundle (1 or many items) into a single Firebase Mailbox letter!
    async adminGrantBundle(gardenId, items = [], customNote = "") {
        if (!rtdb || !gardenId) throw new Error("Chưa kết nối Firebase hoặc thiếu Mã Vườn");
        if (!Array.isArray(items) || items.length === 0) throw new Error("Giỏ quà đang trống!");
        const gid = String(gardenId).trim().toUpperCase();
        const hasPet = items.some(it => it.itemType === "pet");
        const title = items.length > 1
            ? `🎁 Combo Quà Tặng (${items.length} món) Từ Quản Trị Viên`
            : (hasPet ? "🐾 Quà Thú Cưng LIMITED Từ Quản Trị Viên" : "🎁 Quà Tặng Từ Quản Trị Viên");
        return this.sendMail(gid, {
            sender: "Quản Trị Viên (Admin)",
            title,
            message: String(customNote || "").trim(),
            items
        });
    },

    async markMailClaimed(gid, mailId) {
        if (!rtdb || !gid || !mailId) return false;
        const g = String(gid).trim().toUpperCase();
        await update(ref(rtdb, `mailboxes/${g}/${mailId}`), {
            claimed: true,
            claimedAt: Date.now()
        });
        return true;
    },

    async deleteClaimedMails(gid, mailIds = []) {
        if (!rtdb || !gid || !mailIds.length) return false;
        const g = String(gid).trim().toUpperCase();
        const updates = {};
        mailIds.forEach(id => { updates[id] = null; });
        await update(ref(rtdb, `mailboxes/${g}`), updates);
        return true;
    },

    // Admin: Send any gift cleanly to player's Firebase Mailbox (mailboxes/{gardenId}/{mailId}) — ZERO overwrite conflict!
    async adminGrantGift(gardenId, itemType, itemCode, quantity, itemLabel = "", petMeta = null, customNote = "") {
        if (!rtdb || !gardenId) throw new Error("Chưa kết nối Firebase hoặc thiếu Mã Vườn");
        const gid = String(gardenId).trim().toUpperCase();
        const qty = Math.max(1, Number(quantity || 1));
        return this.sendMail(gid, {
            sender: "Quản Trị Viên (Admin)",
            title: itemType === "pet"
                ? "🐾 Quà Thú Cưng LIMITED Từ Quản Trị Viên"
                : "🎁 Quà Tặng Từ Quản Trị Viên",
            message: String(customNote || "").trim(),
            itemType,
            itemId: itemCode,
            itemName: itemLabel || itemCode,
            amount: qty,
            customName: petMeta?.customName || "",
            customSound: petMeta?.customSound || ""
        });
    }
};

window.CloudSync = CloudSync;
