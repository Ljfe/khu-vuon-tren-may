// Firebase Realtime Database Cloud Sync & Friends Co-op (Browser ESM CDN — zero npm!)
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
    getDatabase,
    ref,
    set,
    get,
    update,
    onValue,
    off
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

    getOrCreateGardenId(username = "") {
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
            garden_slots: slots,
            inventory: state.inventory || [],
            user_machines: state.user_machines || [],
            decor,
            stats: { bugsCount, readyCount },
            updatedAt: Date.now()
        };
    },

    // Debounced push to Firebase Realtime Database (preserving remote visitLog!)
    schedulePush(state) {
        if (!rtdb || !state || !state.user || this._isApplyingRemote) return;
        clearTimeout(this._pushTimer);
        this._pushTimer = setTimeout(() => this.pushNow(state), 320);
    },

    async pushNow(state) {
        if (!rtdb || !state || !state.user) return false;
        const snap = this.buildSnapshot(state);
        if (!snap) return false;
        try {
            const gRef = ref(rtdb, `gardens/${snap.gardenId}`);
            // Use update() so we do not overwrite visitLog added by visiting friends!
            await update(gRef, snap);
            return true;
        } catch (e) {
            console.warn("Firebase push failed:", e);
            return false;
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

    // Restore / link a garden by 6-char Garden ID (PC <-> iPhone sync!)
    async fetchGarden(gid) {
        if (!rtdb) throw new Error("Chưa kết nối được Firebase");
        gid = String(gid || "").trim().toUpperCase();
        if (gid.length !== 6) throw new Error("Mã ID vườn gồm đúng 6 ký tự (VD: SKY49A)");
        const snap = await get(ref(rtdb, `gardens/${gid}`));
        if (!snap.exists()) throw new Error(`Không tìm thấy khu vườn có mã ID "${gid}"`);
        const val = snap.val();
        this._gardenCache[gid] = val;
        return val;
    },

    // Fetch ALL gardens from Firebase for the real-time Friends List
    async listAllGardens() {
        if (!rtdb) return [];
        try {
            const snap = await get(ref(rtdb, "gardens"));
            if (!snap.exists()) return [];
            const raw = snap.val() || {};
            const list = Object.values(raw)
                .filter(g => g && g.gardenId && g.displayName)
                .sort((a, b) => (b.level || 1) - (a.level || 1) || (b.updatedAt || 0) - (a.updatedAt || 0));
            list.forEach(g => {
                this._gardenCache[String(g.gardenId).toUpperCase()] = g;
            });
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

        // Check Angel Statue on that floor OR Royal Gold / Crystal / Diamond Pot -> 30% chance caught!
        const floorDecor = data.decor?.floors?.[String(slot.floor_index)] || [];
        const hasGuard = floorDecor.includes("decor_angel") || ["royal_gold", "crystal_prism", "diamond_pot"].includes(slot.pot_code);
        const plantName = typeof plantNameLookup === "function" ? plantNameLookup(slot.plant_code) : slot.plant_code;
        const logs = Array.isArray(data.visitLog) ? data.visitLog.slice(-9) : [];

        if (hasGuard && Math.random() < 0.30) {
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
        if (!snap.exists()) return null;
        const acc = snap.val();
        const expected = await this._sha256(`${acc.salt}:${p}`);
        if (expected !== acc.hash) {
            throw new Error("Sai mật khẩu tài khoản đám mây!");
        }
        const garden = await this.fetchGarden(acc.gardenId);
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
    }
};

window.CloudSync = CloudSync;
