// Core gameplay & UI controller for Khu Vuon Tren May
const AuthUI = {
    switchTab(tab) {
        document.querySelectorAll('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
        const qf = document.getElementById('quick-form');
        if (qf) qf.classList.toggle('hidden', tab !== 'quick');
        document.getElementById('login-form').classList.toggle('hidden', tab !== 'login');
        document.getElementById('register-form').classList.toggle('hidden', tab !== 'register');
        this.showError('');
    },

    async handleQuickStart(e) {
        e.preventDefault();
        this.showError('');
        const displayName = (document.getElementById('quick-name')?.value || '').trim();
        if (!displayName) {
            this.showError('Hãy nhập Tên Nhà Vườn của bạn!');
            return;
        }
        // Anti-spam: limit to 2 instant accounts per device; 3rd+ must register for Admin approval!
        if (window.CloudSync) {
            const regCount = await CloudSync.getDeviceRegCount();
            if (regCount >= 2) {
                SoundFX.playError();
                this.showError('🛡️ Chống spam: Thiết bị này đã tạo đủ 2 tài khoản! Vui lòng Đăng Nhập tài khoản cũ, hoặc sang tab "Đăng Ký" để gửi yêu cầu cho Admin duyệt.');
                return;
            }
        }
        const uname = 'sky_' + Math.random().toString(36).slice(2, 8);
        const pass = 'kvtm_' + Math.random().toString(36).slice(2, 10);
        try {
            const res = await API.post('/api/auth/register', { username: uname, display_name: displayName, password: pass });
            API.setToken(res.token);
            SoundFX.playFanfare();
            Game.enterGame(res.state);
            const gid = window.CloudSync ? CloudSync.getOrCreateGardenId(res.state.user.username) : '';
            if (window.CloudSync) CloudSync.incrementDeviceRegCount();
            Game.toast(`🌤️ Chào mừng ${displayName}! Mã ID vườn của bạn: ${gid}`);
        } catch (err) {
            SoundFX.playError();
            this.showError(err.message);
        }
    },

    async handleRestoreById() {
        this.showError('');
        const gid = (document.getElementById('quick-restore-id')?.value || '').trim().toUpperCase();
        if (!window.CloudSync) {
            this.showError('Đang tải kết nối đám mây Firebase, vui lòng thử lại sau 1 giây!');
            return;
        }
        try {
            const cdata = await CloudSync.fetchGarden(gid);
            const uname = 'sync_' + gid.toLowerCase() + '_' + Math.random().toString(36).slice(2, 5);
            const reg = await API.post('/api/auth/register', { username: uname, display_name: cdata.displayName || 'Nhà Vườn', password: 'sync_pass_123' });
            API.setToken(reg.token);
            CloudSync.setGardenId(gid, reg.state.user.username);
            if (cdata.decor) CloudDecor.save(cdata.decor);
            PetInventory.syncFromCloud(cdata);
            const imp = await API.post('/api/cloud/import', { cloud_data: cdata });
            SoundFX.playFanfare();
            const entered = await Game.enterGameWithSessionCheck(imp.state, gid);
            if (entered) Game.toast(`☁️ Đã khôi phục thành công vườn "${cdata.displayName}" (Mã: ${gid})!`);
        } catch (err) {
            SoundFX.playError();
            this.showError(err.message);
        }
    },

    fillDemo(u, p) {
        this.switchTab('login');
        document.getElementById('login-username').value = u;
        document.getElementById('login-password').value = p;
        SoundFX.playClick();
    },

    showError(msg) {
        const el = document.getElementById('auth-error');
        if (!msg) {
            el.classList.add('hidden');
            el.textContent = '';
        } else {
            el.classList.remove('hidden');
            el.textContent = msg;
        }
    },

    async handleLogin(e) {
        e.preventDefault();
        this.showError('');
        const username = document.getElementById('login-username').value.trim().toLowerCase();
        const password = document.getElementById('login-password').value;
        try {
            const res = await API.post('/api/auth/login', { username, password });
            API.setToken(res.token);
            SoundFX.playHarvest();
            await Game.enterGameWithSessionCheck(res.state);
            return;
        } catch (localErr) {
            // If not found on this device's localStorage (e.g. new iPhone), try Firebase Cloud account!
            if (window.CloudSync && CloudSync.ready) {
                try {
                    const cloud = await CloudSync.loginAccount(username, password);
                    if (cloud && cloud.garden) {
                        const tmpUser = 'cloud_' + username + '_' + Math.random().toString(36).slice(2, 5);
                        const reg = await API.post('/api/auth/register', {
                            username: tmpUser,
                            display_name: cloud.garden.displayName || username,
                            password
                        });
                        API.setToken(reg.token);
                        CloudSync.setGardenId(cloud.account.gardenId, reg.state.user.username);
                        if (cloud.garden.decor) CloudDecor.save(cloud.garden.decor);
                        PetInventory.syncFromCloud(cloud.garden);
                        const imp = await API.post('/api/cloud/import', { cloud_data: cloud.garden });
                        SoundFX.playFanfare();
                        const entered = await Game.enterGameWithSessionCheck(imp.state, cloud.account.gardenId);
                        if (entered) Game.toast(`☁️ Đăng nhập thành công từ đám mây (${username} • #${cloud.account.gardenId})!`);
                        return;
                    }
                } catch (cloudErr) {
                    SoundFX.playError();
                    this.showError(cloudErr.message);
                    return;
                }
            }
            SoundFX.playError();
            this.showError(localErr.message);
        }
    },

    async handleRegister(e) {
        e.preventDefault();
        this.showError('');
        const username = document.getElementById('reg-username').value.trim().toLowerCase();
        const display_name = document.getElementById('reg-display').value.trim();
        const password = document.getElementById('reg-password').value;
        if (!display_name) {
            this.showError('Vui lòng nhập Tên Nhà Vườn!');
            return;
        }
        if (password.length < 4) {
            this.showError('Mật khẩu phải có ít nhất 4 ký tự!');
            return;
        }
        try {
            // 1. Check duplicate username across Firebase Cloud + pending queue BEFORE creating!
            if (window.CloudSync && CloudSync.ready) {
                const chk = await CloudSync.checkUsernameAvailability(username);
                if (chk.status !== 'ok') {
                    SoundFX.playError();
                    this.showError(chk.message);
                    return;
                }
                // 2. Anti-spam: 3rd+ account on the same device requires Admin approval!
                const regCount = await CloudSync.getDeviceRegCount();
                if (regCount >= 2) {
                    await CloudSync.submitPendingRegistration(username, display_name, password);
                    SoundFX.playCoin();
                    this.showError(`🛡️ Chống spam: Thiết bị này đã tạo đủ 2 tài khoản! Tài khoản "${username}" đã được gửi vào danh sách CHỜ ADMIN DUYỆT. Khi Admin duyệt xong, bạn có thể đăng nhập ngay!`);
                    return;
                }
            }

            const res = await API.post('/api/auth/register', { username, display_name, password });
            API.setToken(res.token);
            SoundFX.playLevelUp();
            Game.enterGame(res.state);
            if (window.CloudSync && CloudSync.ready) {
                const gid = CloudSync.getOrCreateGardenId(res.state.user.username);
                CloudSync.bindAccount(username, password, gid, display_name, 'player').catch(() => {});
                CloudSync.incrementDeviceRegCount();
            }
            Game.toast('Chào mừng đến với Khu Vườn Trên Mây! 🌤️');
        } catch (err) {
            SoundFX.playError();
            this.showError(err.message);
        }
    },

    async logout() {
        const curGid = window.CloudSync ? CloudSync.gardenId : '';
        if (window.CloudSync && Game.state) {
            await CloudSync.flushPendingPush(Game.state);
            await CloudSync.releaseSessionOnLogout(curGid);
            CloudSync.stopMyListener();
            CloudSync.stopMailboxListener();
            CloudSync.stopFriendListener();
            CloudSync.isCloudLoaded = false;
            CloudSync.gardenId = '';
        }
        try { await API.post('/api/auth/logout'); } catch (e) {}
        API.setToken('');
        localStorage.removeItem('kvtm_garden_id');
        Game.stopTimers();
        document.getElementById('game-screen').classList.add('hidden');
        document.getElementById('auth-screen').classList.remove('hidden');
        document.getElementById('admin-overlay').classList.add('hidden');
        Game.closeModal();
    }
};

const DECOR_CATALOG = [
    {
        code: 'decor_windchime',
        name: 'Chuông Gió Pha Lê Vỏ Sò',
        slot: 'hang_left',
        img: 'assets/decor/decor_windchime.png?v=202612301516',
        price: 300,
        buff: '+5% EXP tầng mây',
        shortBuff: '+5% EXP',
        desc: 'Treo dưới bụng đám mây, đung đưa trong gió tạo tiếng chuông dịu êm.'
    },
    {
        code: 'decor_lantern',
        name: 'Đèn Lồng Đỏ Viền Vàng',
        slot: 'hang_right',
        img: 'assets/decor/decor_lantern.png?v=202612301516',
        price: 350,
        buff: '+5% Vàng thu hoạch',
        shortBuff: '+5% Vàng',
        desc: 'Treo dưới đáy mây tỏa ánh sáng ấm áp may mắn cho cả tầng.'
    },
    {
        code: 'decor_angel',
        name: 'Tượng Thiên Thần Ôm Sao',
        slot: 'edge',
        img: 'assets/decor/decor_angel.png?v=202612301516',
        price: 550,
        buff: '-5% Thời gian lớn',
        shortBuff: '-5% Giờ lớn',
        desc: 'Đặt ở mép phải đám mây, bảo hộ khu vườn không che chậu cây.'
    },
    {
        code: 'decor_butterfly',
        name: 'Đàn Bướm Phát Sáng',
        slot: 'fly',
        img: 'assets/decor/decor_butterfly.png?v=202612301516',
        price: 480,
        buff: '+5% Tỉ lệ Bọ & EXP',
        shortBuff: '+5% Bọ',
        desc: 'Đàn bướm xanh-vàng bay lượn nhấp nhô lung linh quanh tầng mây.'
    }
];
window.DECOR_CATALOG = DECOR_CATALOG;

// ================= IMMUTABLE 12 ZODIAC PET CATALOG (Shop Template Only — Never Stores Ownership!) =================
const PET_CATALOG = Object.freeze([
    { speciesId: 'rat', code: 'pet_rat', name: 'Chuột', soundText: 'chít chít', price: 650, facing: 'right', gait: 'trot' },
    { speciesId: 'buffalo', code: 'pet_buffalo', name: 'Trâu', soundText: 'nghé ọ', price: 700, facing: 'left', gait: 'trot' },
    { speciesId: 'tiger', code: 'pet_tiger', name: 'Hổ', soundText: 'gừ gừ', price: 850, facing: 'right', gait: 'trot' },
    { speciesId: 'cat', code: 'pet_cat', name: 'Mèo', soundText: 'meo meo', price: 750, facing: 'left', gait: 'trot' },
    { speciesId: 'dragon', code: 'pet_dragon', name: 'Rồng', soundText: 'gràoo', price: 1200, facing: 'right', gait: 'fly' },
    { speciesId: 'snake', code: 'pet_snake', name: 'Rắn', soundText: 'xì xì', price: 750, facing: 'left', gait: 'slither' },
    { speciesId: 'horse', code: 'pet_horse', name: 'Ngựa', soundText: 'hí hí', price: 800, facing: 'right', gait: 'trot' },
    { speciesId: 'goat', code: 'pet_goat', name: 'Dê', soundText: 'be be', price: 720, facing: 'left', gait: 'trot' },
    { speciesId: 'monkey', code: 'pet_monkey', name: 'Khỉ', soundText: 'khẹc khẹc', price: 780, facing: 'right', gait: 'trot' },
    { speciesId: 'rooster', code: 'pet_rooster', name: 'Gà', soundText: 'ò ó o', price: 720, facing: 'left', gait: 'hop' },
    { speciesId: 'dog', code: 'pet_dog', name: 'Chó', soundText: 'gâu gâu', price: 900, facing: 'right', gait: 'trot' },
    { speciesId: 'pig', code: 'pet_pig', name: 'Heo', soundText: 'ụt ịt', price: 800, facing: 'left', gait: 'trot' },
].map(p => Object.freeze({
    ...p,
    isPet: true,
    isLimited: true,
    slot: 'pet',
    img: `assets/pets/${p.code}.png?v=202612260932`,
    buff: '🛡️ Giữ nhà: 80% chặn trộm hoa',
    shortBuff: `🐾 ${p.name} (🛡️80%)`,
    desc: 'Đi dạo canh gác trên tầng mây. Có 80% tỷ lệ phát hiện và đuổi cổ bạn bè khi có ý định hái trộm hoa trên tầng này!'
})));
window.PET_CATALOG = PET_CATALOG;

// ================= 3 PET FOODS CATALOG (4h / 12h / 24h Fullness & Floor Buffs) =================
const PET_FOOD_CATALOG = Object.freeze([
    Object.freeze({
        code: 'pet_food_basic',
        name: 'Bánh Quy Cỏ Mây',
        img: 'assets/items/pet_food_basic.png?v=202612301516',
        price_gold: 150,
        price_diamonds: 0,
        durationHours: 4,
        durationMs: 4 * 3600 * 1000,
        goldBonus: 0,
        expBonus: 0,
        buff: 'No 4 giờ • Bật 🛡️ 80% chống trộm',
        desc: 'Đĩa bánh quy hình xương & cỏ ba lá giòn rụm — giúp linh thú no căng bụng trong 4 giờ!'
    }),
    Object.freeze({
        code: 'pet_food_deluxe',
        name: 'Súp Thần Tiên',
        img: 'assets/items/pet_food_deluxe.png?v=202612301516',
        price_gold: 450,
        price_diamonds: 0,
        durationHours: 12,
        durationMs: 12 * 3600 * 1000,
        goldBonus: 5,
        expBonus: 0,
        buff: 'No 12 giờ • +5% Vàng tầng mây & 🛡️ 80% chống trộm',
        desc: 'Bát súp vàng óng tỏa hương lấp lánh — giúp linh thú no 12 giờ và cộng thêm +5% Vàng thu hoạch ở tầng đó!'
    }),
    Object.freeze({
        code: 'pet_food_royal',
        name: 'Tiệc Hoàng Kim',
        img: 'assets/items/pet_food_royal.png?v=202612301516',
        price_gold: 0,
        price_diamonds: 8,
        durationHours: 24,
        durationMs: 24 * 3600 * 1000,
        goldBonus: 10,
        expBonus: 10,
        buff: 'No 24 giờ • +10% Vàng & EXP tầng mây + 🛡️ 80% chống trộm',
        desc: 'Khay tiệc trái cây & mật ong phát sáng — giúp linh thú no trọn 24 giờ và cộng thêm +10% Vàng & EXP ở tầng đó!'
    })
]);
window.PET_FOOD_CATALOG = PET_FOOD_CATALOG;

// ================= OWNED PETS INVENTORY (Independent Instances with Unique instanceId!) =================
const PetInventory = {
    key() {
        const u = Game.state?.user?.username || 'guest';
        return `kvtm_owned_pets_v1_${u}`;
    },
    findSpecies(speciesOrCode) {
        const raw = String(speciesOrCode || '').trim().toLowerCase();
        const bare = raw.replace(/^pet_/, '');
        return PET_CATALOG.find(p => p.speciesId === bare || p.code === raw) || null;
    },
    _migrateFromLegacyDecor(decorObj) {
        const list = [];
        if (!decorObj) return list;
        const ownedCodes = (Array.isArray(decorObj.owned) ? decorObj.owned : []).filter(c => String(c).startsWith('pet_'));
        const floorMap = {};
        if (decorObj.floors && typeof decorObj.floors === 'object') {
            for (const [fk, arr] of Object.entries(decorObj.floors)) {
                (Array.isArray(arr) ? arr : []).forEach(c => {
                    if (String(c).startsWith('pet_')) {
                        if (!ownedCodes.includes(c)) ownedCodes.push(c);
                        if (floorMap[c] === undefined) floorMap[c] = Number(fk);
                    }
                });
            }
        }
        const now = Math.floor(Date.now() / 1000);
        ownedCodes.forEach((code, idx) => {
            const sp = this.findSpecies(code);
            if (!sp) return;
            const custom = decorObj.petCustom?.[code] || {};
            list.push({
                instanceId: `pet_mig_${now}_${idx}_${sp.speciesId}`,
                speciesId: sp.speciesId,
                customName: (custom.customName || '').trim() || sp.name,
                customSound: (custom.customSound || '').trim() || sp.soundText,
                floorIndex: Number.isInteger(floorMap[code]) ? floorMap[code] : null,
                receivedAt: now
            });
        });
        return list;
    },
    load() {
        try {
            const raw = localStorage.getItem(this.key());
            if (raw !== null) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) return parsed;
            }
        } catch (e) {}
        // Seamless one-time migration from legacy CloudDecor pet_* entries (zero data loss!)
        const legacyDecor = CloudDecor.load();
        const migrated = this._migrateFromLegacyDecor(legacyDecor);
        this.save(migrated);
        return migrated;
    },
    save(list) {
        const clean = Array.isArray(list) ? list : [];
        try { localStorage.setItem(this.key(), JSON.stringify(clean)); } catch (e) {}
        return clean;
    },
    syncFromCloud(cloudObj) {
        if (!cloudObj) return;
        if (Array.isArray(cloudObj.ownedPets)) {
            this.save(cloudObj.ownedPets);
        } else if (cloudObj.decor) {
            const migrated = this._migrateFromLegacyDecor(cloudObj.decor);
            this.save(migrated);
        }
    },
    addInstance(speciesOrCode, customName = '', customSound = '') {
        const sp = this.findSpecies(speciesOrCode);
        if (!sp) return null;
        const list = this.load();
        const rand = Math.random().toString(36).slice(2, 6);
        const inst = {
            instanceId: `pet_${Date.now()}_${rand}`,
            speciesId: sp.speciesId,
            customName: String(customName || '').trim() || sp.name,
            customSound: String(customSound || '').trim() || sp.soundText,
            floorIndex: null,
            receivedAt: Math.floor(Date.now() / 1000)
        };
        list.push(inst);
        this.save(list);
        return inst;
    },
    buyFromEventShop(speciesId) {
        const sp = this.findSpecies(speciesId);
        if (!sp) return;
        const petsEventSale = Boolean(Game.state?.config?.pets_event_sale);
        if (!petsEventSale) {
            SoundFX.playError();
            Game.toast('👑 Vật phẩm Limited độc quyền — Chỉ nhận qua quà tặng từ Admin hoặc sự kiện đặc biệt!', 'error');
            return;
        }
        if ((Game.state?.user?.gold || 0) < sp.price) {
            SoundFX.playError();
            Game.toast(`Cần 🪙 ${sp.price} Vàng để nhận nuôi ${sp.name}!`, 'error');
            return;
        }
        const inst = this.addInstance(sp.speciesId, sp.name, sp.soundText);
        SoundFX.playFanfare();
        Game.toast(`🐾 Đã nhận nuôi bé ${inst.customName} vào Kho Thú Cưng! Hãy chọn tầng mây để thả bé đi dạo nhé ✨`);
        Game.renderModalContent();
        if (window.CloudSync && Game.state) CloudSync.pushNow(Game.state);
    },
    toggleFloor(instanceId, floorIdx) {
        const list = this.load();
        const inst = list.find(p => p.instanceId === instanceId);
        if (!inst) return;
        const sp = this.findSpecies(inst.speciesId);
        const name = inst.customName || sp?.name || 'Thú cưng';
        if (Number(inst.floorIndex) === Number(floorIdx) && inst.floorIndex !== null && inst.floorIndex !== undefined) {
            inst.floorIndex = null;
            SoundFX.playClick();
            Game.toast(`Đã cất ${name} về Kho Thú Cưng 🎒`, 'info');
        } else {
            // Each floor holds at most 1 patrolling Zodiac Pet — return previous pet on that floor to inventory
            list.forEach(p => {
                if (p.instanceId !== instanceId && p.floorIndex !== null && p.floorIndex !== undefined && Number(p.floorIndex) === Number(floorIdx)) {
                    p.floorIndex = null;
                }
            });
            inst.floorIndex = Number(floorIdx);
            SoundFX.playFanfare();
            Game.toast(`🐾 ${name} đã lên canh gác Tầng Mây ${Number(floorIdx) + 1} (🛡️ 80% chặn trộm)!`);
        }
        this.save(list);
        Game.renderGarden();
        Game.renderModalContent();
        if (window.CloudSync && Game.state) CloudSync.pushNow(Game.state);
    },
    getFloorPet(floorIdx, overrideList = null, legacyDecorObj = null) {
        const list = Array.isArray(overrideList) ? overrideList : this.load();
        const found = list.find(p => p && p.floorIndex !== null && p.floorIndex !== undefined && Number(p.floorIndex) === Number(floorIdx));
        if (found) {
            const sp = this.findSpecies(found.speciesId);
            if (!sp) return null;
            return {
                ...found,
                species: sp,
                displayName: found.customName || sp.name,
                displaySound: found.customSound || sp.soundText
            };
        }
        // Fallback for visiting legacy friends who haven't logged in since migration
        if (legacyDecorObj && legacyDecorObj.floors) {
            const petCode = (legacyDecorObj.floors[String(floorIdx)] || []).find(c => String(c).startsWith('pet_'));
            if (petCode) {
                const sp = this.findSpecies(petCode);
                if (sp) {
                    const custom = legacyDecorObj.petCustom?.[petCode] || {};
                    return {
                        instanceId: `legacy_${floorIdx}_${sp.speciesId}`,
                        speciesId: sp.speciesId,
                        floorIndex: Number(floorIdx),
                        species: sp,
                        displayName: (custom.customName || '').trim() || sp.name,
                        displaySound: (custom.customSound || '').trim() || sp.soundText
                    };
                }
            }
        }
        return null;
    },
    getByInstanceId(instanceId, overrideList = null, legacyDecorObj = null) {
        const list = Array.isArray(overrideList) ? overrideList : this.load();
        const found = list.find(p => p && p.instanceId === instanceId);
        if (found) {
            const sp = this.findSpecies(found.speciesId);
            if (!sp) return null;
            return {
                ...found,
                species: sp,
                displayName: found.customName || sp.name,
                displaySound: found.customSound || sp.soundText
            };
        }
        // Fallback for legacy_floor_species IDs
        if (String(instanceId || '').startsWith('legacy_')) {
            const parts = String(instanceId).split('_');
            const fl = Number(parts[1]);
            return this.getFloorPet(fl, overrideList, legacyDecorObj);
        }
        return null;
    },
    findFood(code) {
        return PET_FOOD_CATALOG.find(f => f.code === code) || null;
    },
    isFed(inst) {
        return Boolean(inst && Number(inst.fedUntil || 0) > Date.now());
    },
    getRemainingMs(inst) {
        return Math.max(0, Number(inst?.fedUntil || 0) - Date.now());
    },
    fmtCountdown(ms) {
        const totalSec = Math.max(0, Math.floor(ms / 1000));
        const h = Math.floor(totalSec / 3600);
        const m = Math.floor((totalSec % 3600) / 60);
        const s = totalSec % 60;
        const pad = (n) => String(n).padStart(2, '0');
        return `${pad(h)}:${pad(m)}:${pad(s)}`;
    },
    getFloorFoodBuff(floorIdx, overrideList = null) {
        const fp = this.getFloorPet(floorIdx, overrideList);
        if (!fp || !this.isFed(fp) || !fp.foodTier) return null;
        return this.findFood(fp.foodTier);
    },
    async feedPet(instanceId, foodCode) {
        const food = this.findFood(foodCode);
        if (!food) return;
        const list = this.load();
        const inst = list.find(p => p.instanceId === instanceId);
        if (!inst) return;
        const have = Game.getInvQty('pet_food', food.code);
        if (have < 1) {
            SoundFX.playError();
            Game.toast(`Bạn chưa có ${food.name}! Hãy vào Cửa Hàng → Thức Ăn Thú để mua nhé 🍖`, 'error');
            return;
        }
        try {
            const res = await API.post('/api/pets/consume-food', { food_code: food.code, quantity: 1 });
            const base = Math.max(Date.now(), Number(inst.fedUntil || 0));
            inst.fedUntil = base + food.durationMs;
            inst.foodTier = food.code;
            this.save(list);
            if (res?.state) Game.applyState(res.state);
            SoundFX.playPetEat();
            const sp = this.findSpecies(inst.speciesId);
            const name = inst.customName || sp?.name || 'Linh thú';
            if (inst.floorIndex !== null && inst.floorIndex !== undefined) {
                const fl = Number(inst.floorIndex);
                const lane = document.querySelector(`.cloud-pet-lane[data-pet-floor="${fl}"]`);
                if (lane) lane.dataset.state = 'walking';
                const hb = document.getElementById(`pet-hunger-${fl}`);
                if (hb) hb.classList.add('hidden');
                Game.spawnPetHearts(fl);
                Game.showPetBubble(fl, `${name}: Ngon quá! ${inst.customSound || sp?.soundText || ''}~ ❤️`, false, true, 2600);
            }
            if (Game.activeModal === 'pet_feed') Game.openPetFeedModal(instanceId);
            else if (Game.activeModal === 'shop') Game.renderModalContent();
            Game.toast(`🍖 Đã cho ${name} ăn ${food.name}! No thêm +${food.durationHours} giờ (🛡️ 80% chống trộm)!`);
            if (window.CloudSync && Game.state) CloudSync.pushNow(Game.state);
        } catch (e) {
            SoundFX.playError();
            Game.toast(e.message || 'Không thể cho thú ăn lúc này!', 'error');
        }
    },
    async feedAllPets(foodCode) {
        const food = this.findFood(foodCode);
        if (!food) return;
        const list = this.load();
        const placed = list.filter(p => p.floorIndex !== null && p.floorIndex !== undefined);
        const targets = placed.length > 0 ? placed : list;
        if (!targets.length) {
            Game.toast('Bạn chưa sở hữu linh thú nào để cho ăn!', 'info');
            return;
        }
        const have = Game.getInvQty('pet_food', food.code);
        if (have < 1) {
            SoundFX.playError();
            Game.toast(`Hết ${food.name} rồi! Hãy mua thêm ở tab 🍖 Thức Ăn Thú nhé.`, 'error');
            return;
        }
        // Prioritize hungry pets first, then remaining targets up to available stock
        const sorted = [...targets].sort((a, b) => Number(a.fedUntil || 0) - Number(b.fedUntil || 0));
        const toFeed = sorted.slice(0, Math.min(sorted.length, have));
        try {
            const res = await API.post('/api/pets/consume-food', { food_code: food.code, quantity: toFeed.length });
            const now = Date.now();
            toFeed.forEach(inst => {
                const base = Math.max(now, Number(inst.fedUntil || 0));
                inst.fedUntil = base + food.durationMs;
                inst.foodTier = food.code;
            });
            this.save(list);
            if (res?.state) Game.applyState(res.state);
            SoundFX.playPetEat();
            toFeed.slice(0, 6).forEach((inst, i) => {
                if (inst.floorIndex !== null && inst.floorIndex !== undefined) {
                    setTimeout(() => Game.spawnPetHearts(Number(inst.floorIndex)), i * 110);
                }
            });
            Game.renderGarden();
            if (Game.activeModal) Game.renderModalContent();
            Game.toast(`🍖 Đã cho ${toFeed.length} linh thú ăn ${food.name} (+${food.durationHours} giờ no & 🛡️ 80% chống trộm)!`);
            if (window.CloudSync && Game.state) CloudSync.pushNow(Game.state);
        } catch (e) {
            SoundFX.playError();
            Game.toast(e.message || 'Không thể cho ăn tất cả lúc này!', 'error');
        }
    }
};
window.PetInventory = PetInventory;

const CloudDecor = {
    key() {
        const u = Game.state?.user?.username || 'guest';
        return `kvtm_decor_v1_${u}`;
    },
    load() {
        try {
            const raw = localStorage.getItem(this.key());
            if (raw) return JSON.parse(raw);
        } catch (e) {}
        // Give starter demo windchime & butterfly on Floor 1 for admin so it's immediately visible!
        if (Game.state?.user?.username === 'admin') {
            const def = { owned: ['decor_windchime', 'decor_lantern', 'decor_angel', 'decor_butterfly'], floors: { '0': ['decor_windchime', 'decor_lantern', 'decor_angel', 'decor_butterfly'] } };
            this.save(def);
            return def;
        }
        return { owned: [], floors: {} };
    },
    save(data) {
        try { localStorage.setItem(this.key(), JSON.stringify(data)); } catch (e) {}
    },
    buy(code) {
        const item = DECOR_CATALOG.find(d => d.code === code);
        if (!item) return;
        const data = this.load();
        if (data.owned.includes(code)) {
            Game.toast('Bạn đã sở hữu đồ trang trí này rồi!', 'info');
            return;
        }
        if ((Game.state?.user?.gold || 0) < item.price) {
            SoundFX.playError();
            Game.toast(`Cần 🪙 ${item.price} Vàng để mua ${item.name}!`, 'error');
            return;
        }
        data.owned.push(code);
        this.save(data);
        SoundFX.playFanfare();
        Game.toast(`Đã mua ${item.name}! Hãy chọn tầng mây để gắn nhé 🎀`);
        Game.renderModalContent();
        if (window.CloudSync && Game.state) CloudSync.pushNow(Game.state);
    },
    toggleFloor(floorIdx, code) {
        const data = this.load();
        const fk = String(floorIdx);
        let list = (data.floors[fk] || []).filter(c => !String(c).startsWith('pet_'));
        const item = DECOR_CATALOG.find(d => d.code === code);
        if (list.includes(code)) {
            data.floors[fk] = list.filter(c => c !== code);
            SoundFX.playClick();
            Game.toast(`Đã tháo ${item ? item.name : ''} khỏi Tầng Mây ${floorIdx + 1}`, 'info');
        } else {
            list.push(code);
            data.floors[fk] = list;
            SoundFX.playFanfare();
            Game.toast(`Đã gắn trang trí lên Tầng Mây ${floorIdx + 1} ✨`);
        }
        this.save(data);
        Game.renderGarden();
        Game.renderModalContent();
        if (window.CloudSync && Game.state) CloudSync.pushNow(Game.state);
    },
    getFloorDecor(floorIdx) {
        const data = this.load();
        const codes = (data.floors[String(floorIdx)] || []).filter(c => !String(c).startsWith('pet_'));
        return codes.map(c => DECOR_CATALOG.find(d => d.code === c)).filter(Boolean);
    }
};

const Game = {
    state: null,
    serverOffset: 0,
    selectedSeed: null,
    activeModal: null,
    activeSubTab: 'pots',
    potFilter: 'all',
    seedFilter: 'all',
    decorTargetFloor: 0,
    lastGold: null,
    lastDiamonds: null,
    visitingFriend: null,
    rafId: null,
    lastTickTs: 0,
    lastMachineModalTs: 0,
    pollTimer: null,
    floorObserver: null,
    _slotCache: {},
    MAX_FX_PARTICLES: 18,
    wheelAngle: 0,
    spinning: false,

    async init() {
        if (API.token) {
            try {
                const st = await API.get('/api/state');
                const entered = await this.enterGameWithSessionCheck(st);
                if (entered) return;
            } catch (e) {
                API.setToken('');
            }
        }
        document.getElementById('auth-screen').classList.remove('hidden');
    },

    // Show 2.5D Session Conflict dialog and wait for user's Yes/No choice
    promptSessionConflict(deviceLabel = 'thiết bị khác') {
        return new Promise((resolve) => {
            const bd = document.getElementById('session-dialog-backdrop');
            const title = document.getElementById('session-dialog-title');
            const body = document.getElementById('session-dialog-body');
            if (!bd || !body) return resolve(true);
            title.textContent = '⚠️ Tài Khoản Đang Được Sử Dụng';
            body.innerHTML = `
                <div style="font-size:42px;line-height:1;margin:4px 0;">🔐</div>
                <p style="font-size:14.5px;font-weight:800;color:#5c2b0c;line-height:1.5;margin:4px 0 8px;">
                    Tài khoản này đang được sử dụng ở một thiết bị khác (${deviceLabel}).<br/>
                    Bạn có muốn đăng xuất ở thiết bị khác và tiếp tục chơi tại đây không?
                </p>
                <div id="session-conflict-status" class="hidden" style="font-size:13px;font-weight:800;color:#0369a1;padding:6px 10px;border-radius:12px;background:#e0f2fe;border:1.5px solid #7dd3fc;">
                    ⏳ Đang ép lưu tiến trình từ thiết bị kia...
                </div>
                <div class="bulk-seed-actions" id="session-conflict-btns" style="margin-top:6px;">
                    <button type="button" id="btn-session-cancel" class="btn-glossy btn-cloud">Không (Hủy)</button>
                    <button type="button" id="btn-session-takeover" class="btn-glossy btn-green">Có, Đăng Xuất Máy Kia</button>
                </div>`;
            bd.classList.remove('hidden');
            SoundFX.playError();
            document.getElementById('btn-session-cancel').onclick = () => {
                SoundFX.playClick();
                bd.classList.add('hidden');
                resolve(false);
            };
            document.getElementById('btn-session-takeover').onclick = () => {
                SoundFX.playClick();
                document.getElementById('btn-session-cancel').disabled = true;
                document.getElementById('btn-session-takeover').disabled = true;
                document.getElementById('session-conflict-status')?.classList.remove('hidden');
                resolve(true);
            };
        });
    },

    hideSessionDialog() {
        document.getElementById('session-dialog-backdrop')?.classList.add('hidden');
    },

    // Show center eviction notice on the old device after it finishes emergency-saving!
    handleSessionEvicted() {
        this.stopTimers();
        if (window.CloudSync) {
            CloudSync.stopMyListener();
            CloudSync.stopMailboxListener();
            CloudSync.stopFriendListener();
            CloudSync.stopSessionHeartbeat();
            CloudSync.stopSessionListener();
        }
        API.token = '';
        this.closeModal();
        document.getElementById('game-screen')?.classList.add('hidden');
        document.getElementById('admin-overlay')?.classList.add('hidden');
        document.getElementById('auth-screen')?.classList.remove('hidden');

        const bd = document.getElementById('session-dialog-backdrop');
        const title = document.getElementById('session-dialog-title');
        const body = document.getElementById('session-dialog-body');
        if (bd && body) {
            title.textContent = '☁️ Đã Chuyển Sang Thiết Bị Khác';
            body.innerHTML = `
                <div style="font-size:44px;line-height:1;margin:4px 0;">💾</div>
                <p style="font-size:15px;font-weight:800;color:#5c2b0c;line-height:1.5;margin:6px 0 12px;">
                    Tài khoản của bạn đã được đăng nhập ở thiết bị khác.<br/>
                    Tiến trình vừa được lưu an toàn!
                </p>
                <button type="button" class="btn-glossy btn-gold" onclick="Game.hideSessionDialog()">Đã Hiểu</button>`;
            bd.classList.remove('hidden');
        }
        SoundFX.playCoin();
    },

    // Wait for async Firebase ESM module (window.CloudSync.ready) BEFORE entering game so cache-busting updates NEVER race & rollback!
    async waitForCloudSync(timeoutMs = 5000) {
        if (window.CloudSync && CloudSync.ready) return true;
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            await new Promise(r => setTimeout(r, 50));
            if (window.CloudSync && CloudSync.ready) return true;
        }
        return Boolean(window.CloudSync && CloudSync.ready);
    },

    // Mandatory Single-Session Gate + Clean Firebase Source-of-Truth Pull BEFORE entering/rendering the garden!
    async enterGameWithSessionCheck(initialState, explicitGid = '') {
        let stateToUse = initialState;
        const cloudReady = await this.waitForCloudSync(5000);
        let cloudVerified = false;
        if (cloudReady && initialState?.user) {
            // LOCK ALL CLOUD WRITES until cloud data is cleanly fetched & merged!
            CloudSync.isCloudLoaded = false;
            CloudSync._initialSyncDone = false;
            clearTimeout(CloudSync._pushTimer);

            // 1. Resolve canonical Garden ID for this username (stable across all ?v=... updates!)
            const gid = explicitGid
                ? CloudSync.setGardenId(explicitGid, initialState.user.username)
                : await CloudSync.resolveGardenIdForAccount(initialState.user.username);

            // 2. Check if another device/tab currently holds an active session
            const chk = await CloudSync.checkActiveSession(gid);
            if (chk.conflict) {
                const takeover = await this.promptSessionConflict(chk.session?.deviceLabel || 'thiết bị khác');
                if (!takeover) {
                    API.setToken('');
                    return false;
                }
                // Step A & C: Request emergency force-save from old device (wait up to 2.5s) & claim session!
                await CloudSync.requestForceSaveAndClaim(gid);
            } else {
                await CloudSync.claimActiveSession(gid);
            }

            // 3. Mandatory Source-of-Truth Pull from Firebase BEFORE displaying the garden!
            try {
                const remote = await CloudSync.fetchGardenOrNull(gid);
                if (remote) {
                    CloudSync._isApplyingRemote = true;
                    CloudSync._lastAppliedRemoteAt = Number(remote.updatedAt || Date.now());
                    if (remote.decor) CloudDecor.save(remote.decor);
                    PetInventory.syncFromCloud(remote);
                    const imp = await API.post('/api/cloud/import', { cloud_data: remote });
                    if (imp?.state) {
                        stateToUse = imp.state;
                        CloudSync.setLastSyncAt(gid, Number(remote.updatedAt || Date.now()));
                    }
                    CloudSync._isApplyingRemote = false;
                    CloudSync.isCloudLoaded = true;
                    cloudVerified = true;
                } else {
                    // Brand-new garden genuinely doesn't exist on Firebase yet — safe to create it
                    CloudSync.isCloudLoaded = true;
                    cloudVerified = true;
                }
            } catch (netErr) {
                // Transient network error: keep isCloudLoaded = false so stale localStorage NEVER overwrites Firebase!
                console.warn('Cloud source-of-truth pull deferred (network):', netErr);
                CloudSync.isCloudLoaded = false;
                cloudVerified = false;
            }
            this.hideSessionDialog();
        }
        this.enterGame(stateToUse, cloudVerified);
        return true;
    },

    enterGame(state, sessionPreVerified = false) {
        this.visitingFriend = null;
        this.cloudFriends = [];
        // Block any cloud push until initCloudSyncForUser() finishes attaching listeners!
        if (window.CloudSync) {
            CloudSync._initialSyncDone = false;
            clearTimeout(CloudSync._pushTimer);
        }
        document.getElementById('auth-screen').classList.add('hidden');
        document.getElementById('game-screen').classList.remove('hidden');
        document.getElementById('visit-banner').classList.add('hidden');
        this.applyState(state);
        const airArt = document.getElementById('sky-airship-art');
        if (airArt) airArt.innerHTML = Sprites.floatingAirship();
        if (!this.selectedSeed && state.catalog.plants.length > 0) {
            this.selectedSeed = state.catalog.plants[0].code;
        }
        this.renderQuickSeeds();
        this.startTimers();
        this.initCloudSyncForUser(sessionPreVerified);
        if (!this._resizeBound) {
            this._resizeBound = true;
            let rzTimer = null;
            window.addEventListener('resize', () => {
                clearTimeout(rzTimer);
                rzTimer = setTimeout(() => {
                    this.updateVisibleFloorWindow(false);
                    this.updateBeanstalkHeight();
                }, 150);
            });
        }
        // Auto-enable Mobile Battery Saver on touch/small screens (user can toggle in Settings!)
        this.applyGraphicsMode(this.getGraphicsMode());
        this.bindThermalLifecycle();
        this.initZoomAndHudMenu();
        if (window.WeatherSystem) WeatherSystem.init();
        // Scroll smoothly to bottom (Floor 1)
        const vp = document.getElementById('garden-viewport');
        setTimeout(() => { vp.scrollTop = vp.scrollHeight; }, 80);
    },

    initZoomAndHudMenu() {
        const savedZoom = parseInt(localStorage.getItem('kvtm_garden_zoom') || '100', 10);
        this.applyZoom(Number.isFinite(savedZoom) ? savedZoom : 100, false);

        if (this._zoomHudBound) return;
        this._zoomHudBound = true;

        // Close compact HUD dropdown when clicking outside
        document.addEventListener('click', (e) => {
            const menu = document.getElementById('hud-actions-menu');
            const toggle = document.getElementById('btn-hud-menu-toggle');
            if (!menu || !menu.classList.contains('open')) return;
            if (menu.contains(e.target) || (toggle && toggle.contains(e.target))) return;
            menu.classList.remove('open');
        });

        // Ctrl + Mouse Wheel smooth garden zoom
        const vp = document.getElementById('garden-viewport');
        if (vp) {
            vp.addEventListener('wheel', (e) => {
                if (!e.ctrlKey && !e.metaKey) return;
                e.preventDefault();
                this.adjustZoom(e.deltaY < 0 ? 10 : -10);
            }, { passive: false });
        }
    },

    toggleHudMenu(e) {
        if (e) e.stopPropagation();
        const menu = document.getElementById('hud-actions-menu');
        if (!menu) return;
        menu.classList.toggle('open');
        SoundFX.playClick();
    },

    closeHudMenu() {
        const menu = document.getElementById('hud-actions-menu');
        if (menu) menu.classList.remove('open');
    },

    applyZoom(pct, playSound = true) {
        const clamped = Math.max(60, Math.min(130, Math.round(pct / 10) * 10));
        this.gardenZoom = clamped;
        localStorage.setItem('kvtm_garden_zoom', String(clamped));
        const col = document.querySelector('.garden-column');
        if (col) col.style.setProperty('--garden-zoom', String(clamped / 100));
        const lbl = document.getElementById('zoom-val-btn');
        if (lbl) lbl.textContent = `${clamped}%`;
        if (playSound) SoundFX.playClick();
        requestAnimationFrame(() => this.updateBeanstalkHeight());
    },

    adjustZoom(delta) {
        const cur = this.gardenZoom || 100;
        this.applyZoom(cur + delta, true);
    },

    resetZoom() {
        this.applyZoom(100, true);
        this.toast('🔍 Đã đặt lại mức thu phóng 100%', 'info');
    },

    getGraphicsMode() {
        const saved = localStorage.getItem('kvtm_gfx_mode');
        if (saved === 'battery' || saved === 'max') return saved;
        const isMobile = window.innerWidth <= 768 || (navigator.maxTouchPoints || 0) > 0;
        return isMobile ? 'battery' : 'max';
    },

    applyGraphicsMode(mode) {
        const m = (mode === 'battery') ? 'battery' : 'max';
        localStorage.setItem('kvtm_gfx_mode', m);
        document.body.classList.toggle('battery-saver', m === 'battery');
        return m;
    },

    toggleGraphicsMode() {
        const next = this.getGraphicsMode() === 'battery' ? 'max' : 'battery';
        this.applyGraphicsMode(next);
        SoundFX.playClick();
        if (this.activeModal === 'sync') this.renderModalContent();
        this.toast(next === 'battery'
            ? '🔋 Đã bật chế độ Tiết Kiệm Pin (Mượt & Mát máy)!'
            : '✨ Đã bật chế độ Đẹp Tối Đa (Full hiệu ứng)!', 'info');
    },

    updatePausedClass() {
        const modalOpen = Boolean(this.activeModal) || !document.getElementById('admin-overlay')?.classList.contains('hidden');
        const shouldPause = document.hidden || this._windowBlurred || modalOpen;
        document.body.classList.toggle('game-paused', shouldPause);
    },

    bindThermalLifecycle() {
        if (this._thermalBound) return;
        this._thermalBound = true;
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.updatePausedClass();
                if (window.CloudSync && CloudSync.ready) {
                    // Flush any pending save (<500ms ago) BEFORE going offline so phone never loses the last tap!
                    CloudSync.flushPendingPush(this.state).finally(() => {
                        if (document.hidden) CloudSync.setOnlineState(false);
                    });
                }
            } else {
                this._windowBlurred = false;
                this.updatePausedClass();
                if (window.CloudSync && CloudSync.ready) CloudSync.setOnlineState(true);
                this.onTick();
            }
        });
        window.addEventListener('pagehide', () => {
            if (window.CloudSync && CloudSync.ready) CloudSync.flushPendingPush(this.state);
        });
        window.addEventListener('blur', () => {
            this._windowBlurred = true;
            this.updatePausedClass();
        });
        window.addEventListener('focus', () => {
            this._windowBlurred = false;
            this.updatePausedClass();
            this.onTick();
        });
    },

    // Throttled 1Hz game loop (replaces 60-120fps rAF to prevent iPhone ProMotion overheating!)
    startTimers() {
        this.stopTimers();
        this.tickTimer = setInterval(() => {
            if (document.hidden || document.body.classList.contains('game-paused')) return;
            this.onTick();
        }, 1000);
        this.pollTimer = setInterval(() => {
            if (document.hidden) return;
            this.refreshState(true);
        }, 25000);
        this.startPetChatterLoop();
    },

    stopTimers() {
        if (this.tickTimer) clearInterval(this.tickTimer);
        if (this.rafId) cancelAnimationFrame(this.rafId);
        if (this.pollTimer) clearInterval(this.pollTimer);
        this.stopPetChatterLoop();
        if (this.floorObserver) {
            this.floorObserver.disconnect();
            this.floorObserver = null;
        }
        this.tickTimer = null;
        this.rafId = null;
        this.pollTimer = null;
    },

    nowSec() {
        return Date.now() / 1000 + this.serverOffset;
    },

    _slotsSignature(slots) {
        return (slots || []).map(s => `${s.floor_index}:${s.slot_index}:${s.pot_code || ''}:${s.pot_level || 0}:${s.plant_code || ''}:${Math.round(s.planted_at || 0)}:${s.watered ? 1 : 0}`).join('|');
    },

    initCloudSyncForUser(sessionPreVerified = false) {
        const tryStart = async () => {
            if (!window.CloudSync || !this.state?.user) return false;
            // 1. Always resolve the canonical Garden ID for this username across Phone & PC!
            const gid = await CloudSync.resolveGardenIdForAccount(this.state.user.username);
            if (!sessionPreVerified) {
                await CloudSync.claimActiveSession(gid);
            }
            // Start 20s heartbeat, real-time session eviction listener & Firebase Mailbox listener!
            CloudSync.startSessionHeartbeat(gid);
            CloudSync.listenActiveSession(gid, () => this.handleSessionEvicted());
            CloudSync.listenMyMailbox(gid, (mails) => this.onMailboxUpdate(mails));

            // 2. If not already pre-pulled by enterGameWithSessionCheck, pull Source-of-Truth from Firebase FIRST!
            if (!sessionPreVerified) {
                CloudSync.isCloudLoaded = false;
                try {
                    const remote = await CloudSync.fetchGardenOrNull(gid);
                    if (remote) {
                        CloudSync._isApplyingRemote = true;
                        CloudSync._lastAppliedRemoteAt = Number(remote.updatedAt || Date.now());
                        if (remote.decor) CloudDecor.save(remote.decor);
                        PetInventory.syncFromCloud(remote);
                        const imp = await API.post('/api/cloud/import', { cloud_data: remote });
                        if (imp?.state) {
                            this.applyState(imp.state);
                            CloudSync.setLastSyncAt(gid, Number(remote.updatedAt || Date.now()));
                            this.toast(`☁️ Đã đồng bộ vườn Cấp ${remote.level} (#${gid}) chuẩn từ Firebase Cloud!`, 'info');
                        }
                        CloudSync._isApplyingRemote = false;
                        CloudSync.isCloudLoaded = true;
                        CloudSync._initialSyncDone = true;
                    } else {
                        // Brand-new garden not on Firebase yet
                        CloudSync.isCloudLoaded = true;
                        CloudSync._initialSyncDone = true;
                        CloudSync.pushNow(this.state);
                    }
                } catch (e) {
                    console.warn('Cloud pull failed — writes stay locked to prevent rollback:', e);
                    CloudSync.isCloudLoaded = false;
                    CloudSync._initialSyncDone = false;
                }
            } else {
                CloudSync._initialSyncDone = true;
                // Push only if garden didn't exist on cloud yet
                if (CloudSync.isCloudLoaded && !CloudSync._lastAppliedRemoteAt) CloudSync.pushNow(this.state);
            }

            CloudSync.listenMyGarden(gid, async (remote) => {
                if (!remote || !this.state || this.visitingFriend || CloudSync._isApplyingRemote) return;
                const remoteUpdatedAt = Number(remote.updatedAt || 0);
                // Ignore echoes of our own push or already-applied snapshots
                if (remoteUpdatedAt && remoteUpdatedAt <= CloudSync._lastPushedAt) return;
                if (remoteUpdatedAt && remoteUpdatedAt <= (CloudSync._lastAppliedRemoteAt || 0)) return;

                const loc = this.state.user;
                const remoteInvSig = Array.isArray(remote.inventory)
                    ? remote.inventory.map(i => `${i.item_type}:${i.item_code}:${i.quantity}`).sort().join('|')
                    : '';
                const localInvSig = (this.state.inventory || [])
                    .map(i => `${i.item_type}:${i.item_code}:${i.quantity}`).sort().join('|');
                const remoteSlotsSig = this._slotsSignature(remote.garden_slots);
                const localSlotsSig = this._slotsSignature(this.state.garden_slots);
                const remotePetsSig = Array.isArray(remote.ownedPets)
                    ? remote.ownedPets.map(p => `${p.instanceId}:${p.floorIndex}:${p.customName}`).join('|')
                    : '';
                const localPetsSig = PetInventory.load()
                    .map(p => `${p.instanceId}:${p.floorIndex}:${p.customName}`).join('|');

                const fullStateChanged = (
                    (remote.level || 1) !== (loc.level || 1) ||
                    (remote.exp ?? loc.exp) !== loc.exp ||
                    (remote.floors_unlocked || 2) !== (loc.floors_unlocked || 2) ||
                    (remote.gold ?? loc.gold) !== loc.gold ||
                    (remote.diamonds ?? loc.diamonds) !== loc.diamonds ||
                    (remote.wheel_pot_code || '') !== (loc.wheel_pot_code || '') ||
                    (remote.displayName && remote.displayName !== loc.display_name) ||
                    remoteInvSig !== localInvSig ||
                    remoteSlotsSig !== localSlotsSig ||
                    (Array.isArray(remote.ownedPets) && remotePetsSig !== localPetsSig)
                );
                if (fullStateChanged) {
                    try {
                        CloudSync._isApplyingRemote = true;
                        CloudSync._lastAppliedRemoteAt = remoteUpdatedAt || Date.now();
                        if (remote.decor) CloudDecor.save(remote.decor);
                        PetInventory.syncFromCloud(remote);
                        const imp = await API.post('/api/cloud/import', { cloud_data: remote });
                        if (imp?.state) {
                            this.applyState(imp.state);
                            CloudSync.setLastSyncAt(gid, remoteUpdatedAt || Date.now());
                        }
                    } catch (e) {
                        console.warn('Real-time cloud sync warn:', e);
                    } finally {
                        CloudSync._isApplyingRemote = false;
                    }
                    return;
                }

                // Also apply remote slot updates if friend watered or caught a bug (never revert a bug we just cleared!)
                if (Array.isArray(remote.garden_slots) && remote.garden_slots.length === this.state.garden_slots.length) {
                    let changed = false;
                    const guardActive = Date.now() < (CloudSync._bugGuardUntil || 0);
                    for (const rs of remote.garden_slots) {
                        const local = this.state.garden_slots.find(s => s.floor_index === rs.floor_index && s.slot_index === rs.slot_index);
                        if (!local) continue;
                        const remoteBug = (local.plant_code && rs.has_bug) ? 1 : 0;
                        const allowBugSync = !(guardActive && !local.has_bug && remoteBug);
                        if ((allowBugSync && local.has_bug !== remoteBug) || local.watered !== rs.watered || Math.abs((local.grow_duration || 0) - (rs.grow_duration || 0)) > 0.5) {
                            if (allowBugSync) {
                                local.has_bug = remoteBug;
                                local.bug_type = remoteBug ? (rs.bug_type || null) : null;
                            }
                            local.watered = rs.watered;
                            local.grow_duration = rs.grow_duration;
                            changed = true;
                        }
                    }
                    if (changed) {
                        CloudSync._isApplyingRemote = true;
                        CloudSync._lastAppliedRemoteAt = remoteUpdatedAt || Date.now();
                        this.renderGarden();
                        this.renderHUD();
                        CloudSync._isApplyingRemote = false;
                    }
                }
            });
            return true;
        };
        tryStart().then(ok => { if (!ok) setTimeout(tryStart, 900); });
    },

    applyState(st) {
        if (!st) return;
        this.state = st;
        if (st.server_time) {
            this.serverOffset = st.server_time - Date.now() / 1000;
        }
        this.renderHUD();
        this.renderGarden();
        this.renderQuickSeeds();
        if (this.activeModal && !['sync', 'blindbag_send', 'blindbag_unbox'].includes(this.activeModal)) {
            const modalBody = document.getElementById('modal-body');
            const activeEl = document.activeElement;
            const isTypingInModal = modalBody && activeEl && modalBody.contains(activeEl) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName);
            if (!isTypingInModal) {
                this.renderModalContent();
            }
        }
        if (window.CloudSync && !this.visitingFriend) {
            CloudSync.schedulePush(st);
        }
    },

    async refreshState(silent = false) {
        if (!API.token) return;
        try {
            const st = await API.get('/api/state');
            this.applyState(st);
        } catch (e) {
            if (!silent) this.toast(e.message, 'error');
        }
    },

    formatRichGold(text) {
        const safe = String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return safe.replace(/🪙|💰|🟡/g, '<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />');
    },

    toast(msg, type = 'success') {
        const container = document.getElementById('toast-container');
        const el = document.createElement('div');
        el.className = `toast ${type}`;
        el.innerHTML = this.formatRichGold(msg);
        container.appendChild(el);
        setTimeout(() => {
            el.style.opacity = '0';
            el.style.transition = 'opacity 0.3s';
            setTimeout(() => el.remove(), 320);
        }, 2800);
    },

    _fxTextPool: [],
    _fxTextIdx: 0,
    _fxFlyPool: [],
    _fxFlyIdx: 0,

    _getPooledText(layer) {
        if (this._fxTextPool.length < 15) {
            const el = document.createElement('div');
            el.className = 'float-pop';
            el.style.display = 'none';
            layer.appendChild(el);
            this._fxTextPool.push(el);
            return el;
        }
        const el = this._fxTextPool[this._fxTextIdx % this._fxTextPool.length];
        this._fxTextIdx++;
        return el;
    },

    _getPooledFly(layer) {
        if (this._fxFlyPool.length < 15) {
            const img = document.createElement('img');
            img.className = 'fly-reward';
            img.style.display = 'none';
            layer.appendChild(img);
            this._fxFlyPool.push(img);
            return img;
        }
        const img = this._fxFlyPool[this._fxFlyIdx % this._fxFlyPool.length];
        this._fxFlyIdx++;
        return img;
    },

    spawnFloatText(slotId, text) {
        const slotEl = document.querySelector(`[data-slot-id="${slotId}"]`);
        const layer = document.getElementById('fx-layer');
        if (!layer) return;
        const rect = slotEl ? slotEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0 };
        const el = this._getPooledText(layer);
        clearTimeout(el._hideTimer);
        el.innerHTML = this.formatRichGold(text);
        el.style.left = `${rect.left + rect.width / 2}px`;
        el.style.top = `${rect.top + 24}px`;
        el.style.display = 'block';
        el.style.animation = 'none';
        void el.offsetWidth;
        el.style.animation = '';
        el._hideTimer = setTimeout(() => { el.style.display = 'none'; }, 1400);
    },

    // Transient 1.0s watering can + splash droplets VFX — self-destructs on animationend + 1300ms failsafe!
    spawnWaterSplash(slotId) {
        const slotEl = document.querySelector(`.garden-slot[data-slot-id="${slotId}"]`);
        const layer = document.getElementById('fx-layer');
        if (!layer || !slotEl) return;
        const rect = slotEl.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        const fx = document.createElement('div');
        fx.className = 'water-splash-fx';
        fx.style.left = `${rect.left + rect.width * 0.5}px`;
        fx.style.top = `${rect.top + rect.height * 0.48}px`;
        const drops = [
            { tx: -26, ty: 18, d: 0.08 },
            { tx: -12, ty: 26, d: 0.14 },
            { tx: 0,   ty: 28, d: 0.10 },
            { tx: 14,  ty: 24, d: 0.16 },
            { tx: 26,  ty: 16, d: 0.12 },
        ];
        fx.innerHTML = `
            <img src="assets/ui/tool_water.png?v=202612301516" alt="" class="water-splash-can" draggable="false" />
            ${drops.map(p => `<span class="water-splash-drop" style="--tx:${p.tx}px;--ty:${p.ty}px;--d:${p.d}s;"></span>`).join('')}
        `;
        layer.appendChild(fx);

        const cleanup = () => {
            if (fx.parentNode) fx.remove();
        };
        fx.addEventListener('animationend', (ev) => {
            if (ev.target === fx) cleanup();
        }, { once: true });
        setTimeout(cleanup, 1300);
    },

    animateCounter(textId, pillId, fromVal, toVal) {
        const el = document.getElementById(textId);
        if (!el) return;
        if (fromVal === null || fromVal === toVal) {
            el.textContent = toVal.toLocaleString('vi-VN');
            return;
        }
        const pill = document.getElementById(pillId);
        if (pill) {
            pill.classList.add('hud-bump');
            setTimeout(() => pill.classList.remove('hud-bump'), 220);
        }
        const start = performance.now();
        const dur = 420;
        const step = (now) => {
            const t = Math.min(1, (now - start) / dur);
            const cur = Math.round(fromVal + (toVal - fromVal) * t);
            el.textContent = cur.toLocaleString('vi-VN');
            if (t < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    },

    spawnFlyToHUD(slotId, iconSrc, targetPillId) {
        const slotEl = document.querySelector(`[data-slot-id="${slotId}"]`);
        const targetEl = document.getElementById(targetPillId);
        const layer = document.getElementById('fx-layer');
        if (!layer || !targetEl) return;
        const sRect = slotEl ? slotEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 };
        const tRect = targetEl.getBoundingClientRect();
        const startX = sRect.left + sRect.width / 2 - 15;
        const startY = sRect.top + 20;
        const dx = (tRect.left + tRect.width / 2 - 15) - startX;
        const dy = (tRect.top + tRect.height / 2 - 15) - startY;

        const img = this._getPooledFly(layer);
        clearTimeout(img._hideTimer);
        img.src = iconSrc;
        img.style.transition = 'none';
        img.style.left = `${startX}px`;
        img.style.top = `${startY}px`;
        img.style.opacity = '1';
        img.style.transform = 'translate3d(0, 0, 0) scale(1.15)';
        img.style.display = 'block';

        requestAnimationFrame(() => {
            img.style.transition = '';
            img.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(0.55)`;
            img.style.opacity = '0.25';
        });
        img._hideTimer = setTimeout(() => { img.style.display = 'none'; }, 820);
    },

    toggleSound() {
        if (typeof WeatherSystem !== 'undefined' && window.SoundFX) {
            SoundFX.bgmMood = WeatherSystem.isNight ? 'night' : 'day';
        }
        const on = SoundFX.toggle();
        const btn = document.getElementById('btn-sound');
        if (btn) btn.textContent = on ? '🔊' : '🔇';
        this.toast(on
            ? (SoundFX.bgmMood === 'night' ? '🔊 Đã bật âm thanh & nhạc piano Ban Đêm!' : '🔊 Đã bật âm thanh & nhạc piano Ban Ngày!')
            : '🔇 Đã tắt âm thanh!', 'info');
    },

    fmtTime(sec) {
        sec = Math.max(0, Math.ceil(sec));
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return m > 0 ? `${m}p${s < 10 ? '0' : ''}${s}s` : `${s}s`;
    },

    getPlant(code) {
        return (this.state?.catalog?.plants || []).find(p => p.code === code);
    },
    getPot(code) {
        return (this.state?.catalog?.pots || []).find(p => p.code === code);
    },
    getMachine(code) {
        return (this.state?.catalog?.machines || []).find(m => m.code === code);
    },
    getRecipe(code) {
        return (this.state?.catalog?.recipes || []).find(r => r.code === code);
    },
    getItemName(type, code) {
        if (type === 'crop') return this.getPlant(code)?.name || code;
        if (type === 'pot') return this.getPot(code)?.name || code;
        if (type === 'product') return this.getRecipe(code)?.name || code;
        if (code === 'fertilizer') return 'Phân Bón Thần Kỳ';
        if (code === 'upgrade_stone') return 'Đá Nâng Cấp Chậu';
        if (code === 'lucky_charm') return 'Cỏ 4 Lá May Mắn';
        return code;
    },
    getInvQty(type, code) {
        const found = (this.state?.inventory || []).find(i => i.item_type === type && i.item_code === code);
        return found ? found.quantity : 0;
    },

    renderHUD() {
        const u = this.state.user;
        document.getElementById('hud-level').textContent = u.level;
        document.getElementById('hud-name').textContent = u.display_name;
        document.getElementById('hud-role-badge').classList.toggle('hidden', u.role !== 'admin');
        document.getElementById('btn-admin-panel').classList.toggle('hidden', u.role !== 'admin');

        const pct = Math.min(100, Math.round((u.exp / Math.max(1, u.exp_needed)) * 100));
        document.getElementById('hud-exp-bar').style.width = `${pct}%`;
        document.getElementById('hud-exp-text').textContent = `${u.exp} / ${u.exp_needed} EXP`;

        this.animateCounter('hud-gold', 'hud-gold-pill', this.lastGold, u.gold);
        this.animateCounter('hud-diamonds', 'hud-diamond-pill', this.lastDiamonds, u.diamonds);
        this.lastGold = u.gold;
        this.lastDiamonds = u.diamonds;

        document.getElementById('hud-rep').textContent = u.reputation.toLocaleString('vi-VN');
        document.getElementById('hud-barn').textContent = `${this.state.warehouse_used}/${u.warehouse_capacity}`;
        document.getElementById('btn-sound').textContent = SoundFX.enabled ? '🔊' : '🔇';

        // Badges (use Firebase UTC+7 attendance if loaded so PC & iPhone stay 100% synced!)
        const dailyAvail = this.isDailyAvailableToday();
        document.getElementById('badge-daily').classList.toggle('hidden', !dailyAvail);

        const readyQuests = (this.state.daily_quests || []).filter(q => !q.claimed && q.progress >= q.target).length;
        const bq = document.getElementById('badge-quests');
        bq.textContent = readyQuests;
        bq.classList.toggle('hidden', readyQuests === 0);

        const readyOrders = (this.state.orders || []).filter(o =>
            o.items.every(it => this.getInvQty(it.type, it.code) >= it.qty)
        ).length;
        const bo = document.getElementById('badge-orders');
        bo.textContent = readyOrders;
        bo.classList.toggle('hidden', readyOrders === 0);

        const airBtn = document.getElementById('sky-airship-btn');
        const airTag = document.getElementById('sky-airship-tag');
        if (airBtn) airBtn.classList.toggle('ready-glow', readyOrders > 0);
        if (airTag) airTag.textContent = readyOrders > 0 ? `📦 Giao Ngay (${readyOrders})` : '🎈 Đơn Hàng';

        // Count bugs ONLY on pots that actually have a plant (seedId !== null && hasBug === true)
        const bugsCount = (this.state.garden_slots || []).filter(s => Boolean(s.plant_code && s.has_bug)).length;
        const bb = document.getElementById('badge-bugs');
        if (bb) {
            bb.textContent = bugsCount;
            bb.classList.toggle('hidden', bugsCount === 0);
        }

        const now = this.nowSec();
        const readyMachines = (this.state.user_machines || []).filter(m =>
            m.crafting_recipe && now >= (m.craft_started_at || 0) + (m.craft_duration || 0)
        ).length;
        document.getElementById('badge-machines').classList.toggle('hidden', readyMachines === 0);

        const readyHarvest = (this.state.garden_slots || []).filter(s =>
            s.plant_code && now >= (s.planted_at || 0) + (s.grow_duration || 0)
        ).length;
        const bh = document.getElementById('badge-harvest');
        bh.textContent = readyHarvest;
        bh.classList.toggle('hidden', readyHarvest === 0);
    },

    renderQuickSeeds() {
        const container = document.getElementById('quick-seeds');
        if (!this.state) return;
        const lvl = this.state.user.level;
        container.innerHTML = this.state.catalog.plants.map(p => {
            const locked = lvl < p.unlock_level;
            const active = this.selectedSeed === p.code;
            const ownedSeeds = this.getInvQty('seed', p.code);
            return `
            <div class="seed-chip ${active ? 'active' : ''} ${locked ? 'locked' : ''}"
                 onclick="Game.selectSeed('${p.code}')"
                 title="${p.name} — Lớn: ${p.grow_time}s | Bán: ${p.sell_price} Vàng | EXP: +${p.exp_reward}${ownedSeeds > 0 ? ` | Kho hạt: x${ownedSeeds}` : ''}">
                ${Sprites.plant(p, 3, 30)}
                <div class="seed-chip-info">
                    <span class="seed-chip-name">${p.name}${ownedSeeds > 0 ? `<span class="seed-chip-owned">x${ownedSeeds}</span>` : ''}</span>
                    <span class="seed-chip-price">${locked ? `🔒 Cấp ${p.unlock_level}` : (ownedSeeds > 0 ? `🎒 Có x${ownedSeeds} • ⏱${p.grow_time}s` : `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${p.seed_price} • ⏱${p.grow_time}s`)}</span>
                </div>
            </div>`;
        }).join('');
    },

    selectSeed(code) {
        const p = this.getPlant(code);
        if (!p) return;
        if (this.state.user.level < p.unlock_level) {
            this.toast(`Cần đạt Cấp ${p.unlock_level} để mở khóa ${p.name}!`, 'error');
            SoundFX.playError();
            return;
        }
        this.selectedSeed = this.selectedSeed === code ? null : code;
        SoundFX.playClick();
        this.renderQuickSeeds();
    },

    getSlotGrowth(slot) {
        if (!slot.plant_code) return { stage: -1, remaining: 0, ready: false, progress: 0 };
        const now = this.nowSec();
        const elapsed = Math.max(0, now - (slot.planted_at || 0));
        const weatherSpeedBoost = (window.WeatherSystem && WeatherSystem.hasRainGrowthBuff()) ? 0.95 : 1.0;
        const dur = Math.max(1, (slot.grow_duration || 1) * weatherSpeedBoost);
        const progress = Math.min(1, elapsed / dur);
        const remaining = Math.max(0, dur - elapsed);
        let stage = 0;
        if (progress >= 1) stage = 3;
        else if (progress >= 0.6) stage = 2;
        else if (progress >= 0.25) stage = 1;
        return { stage, remaining, ready: progress >= 1, progress };
    },

    renderGarden() {
        const container = document.getElementById('floors-container');
        const isVisiting = !!this.visitingFriend;
        const slots = isVisiting ? this.visitingFriend.garden_slots : this.state.garden_slots;
        const floorsUnlocked = isVisiting ? this.visitingFriend.owner.floors_unlocked : this.state.user.floors_unlocked;
        const cfg = this.state.config;
        let html = '';

        // Always render 1 locked floor at the very top (UNLIMITED procedural floors!)
        if (!isVisiting) {
            const nextNum = floorsUnlocked + 1;
            let reqLvl, cost, stones = 0;
            if (nextNum <= 8) {
                reqLvl = 1 + (nextNum - 2) * Number(cfg.floor_unlock_level_step || 2);
                cost = Math.max(300, Number(cfg.floor_unlock_base_gold || 600) + (nextNum - 3) * Number(cfg.floor_unlock_gold_step || 950));
            } else {
                const growthRate = Number(cfg.floor_unlock_growth_rate || 1.35);
                reqLvl = Math.max(1, nextNum * 3);
                const rawGold = 2000 * Math.pow(growthRate, nextNum - 1);
                cost = rawGold >= 10000 ? Math.round(rawGold / 1000) * 1000 : Math.round(rawGold / 100) * 100;
                stones = Math.min(20, Math.max(2, (nextNum - 7) * 2));
            }
            const hasStones = stones === 0 || this.getInvQty('special', 'upgrade_stone') >= stones;
            const canUnlock = this.state.user.level >= reqLvl && this.state.user.gold >= cost && hasStones;
            html += `
            <div class="cloud-floor cloud-floor-locked">
                ${Sprites.cloudIsland(nextNum, true)}
                <div class="locked-floor-panel">
                    <h3>☁️ Tầng Mây ${nextNum} (Đang Khóa)</h3>
                    <p>Mở thêm 6 vị trí đặt chậu mới trên cây đậu thần! Yêu cầu: <strong>Cấp ${reqLvl}</strong> & <strong><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${cost.toLocaleString('vi-VN')} Vàng</strong>${stones > 0 ? ` & <strong>✨ ${stones} Đá Sao</strong>` : ''}</p>
                    <button class="btn-glossy ${canUnlock ? 'btn-amber' : 'btn-gray'} btn-sm" onclick="Game.unlockFloor()">
                        🔓 Mở Khóa Tầng Mây ${nextNum}
                    </button>
                </div>
            </div>`;
        }

        // Universal Windowed DOM: render empty height-preserving placeholders first, then hydrate ONLY the sliding window!
        // Keep .cloud-floor z-index:auto so 2-layer Cloud Sandwiching (cloud_back z:1 -> Center Beanstalk z:2 -> cloud_front z:3 -> Pots z:12+fl) works seamlessly!
        for (let fl = floorsUnlocked - 1; fl >= 0; fl--) {
            html += `<section class="cloud-floor cloud-floor-virtual offscreen-paused" data-floor="${fl}" data-floor-id="${fl + 1}" data-hydrated="0" style="--fl-z:${12 + fl};"></section>`;
        }
        // Storybook Meadow Valley & Ancient Beanstalk Roots at the very bottom beneath Floor 1!
        html += `<div class="valley-base-scene" id="valley-base-scene" aria-hidden="true"><img src="assets/sprites/beanstalk_base.png?v=202612301516" alt="" class="valley-base-img" draggable="false" /></div>`;

        // Preserve live pet DOM nodes across garden re-renders so walking animations NEVER freeze or reset!
        const preservedPets = new Map();
        container.querySelectorAll('.cloud-pet-lane[data-pet-floor][data-pet-instance]').forEach(el => {
            preservedPets.set(`${el.dataset.petFloor}:${el.dataset.petInstance}:${el.dataset.visiting || '0'}`, el);
        });

        container.innerHTML = html;
        this._preservedPets = preservedPets;
        this._hydratedFloors = new Set();
        this._slotCache = {};
        this.bindGardenDelegation();
        this.setupFloorObserver();
        this.updateVisibleFloorWindow(true);
        this.updateBeanstalkHeight();
        requestAnimationFrame(() => {
            this.updateVisibleFloorWindow(false);
            this.updateBeanstalkHeight();
        });
    },

    renderFloorInnerHTML(fl, slots, isVisiting) {
        const floorSlots = (slots || []).filter(s => s.floor_index === fl);
        const emptyPotsOnFloor = floorSlots.filter(s => s.pot_code && !s.plant_code).length;
        const activeDecorObj = isVisiting ? (this.visitingFriend?.decor || {}) : CloudDecor.load();
        const decors = isVisiting
            ? (activeDecorObj.floors?.[String(fl)] || []).filter(c => !String(c).startsWith('pet_')).map(c => DECOR_CATALOG.find(d => d.code === c)).filter(Boolean)
            : CloudDecor.getFloorDecor(fl);
        const decorHtml = decors.map(d => {
            if (d.slot === 'hang_left') return `<img src="${d.img}" alt="${d.name}" class="cloud-decor-hang hang-left" loading="lazy" decoding="async" draggable="false" />`;
            if (d.slot === 'hang_right') return `<img src="${d.img}" alt="${d.name}" class="cloud-decor-hang hang-right" loading="lazy" decoding="async" draggable="false" />`;
            if (d.slot === 'edge') return `<img src="${d.img}" alt="${d.name}" class="cloud-decor-edge" loading="lazy" decoding="async" draggable="false" />`;
            return `<img src="${d.img}" alt="${d.name}" class="cloud-decor-fly" loading="lazy" decoding="async" draggable="false" />`;
        }).join('');

        // Independent Owned Pet Instance patrolling this floor (from user.ownedPets!)
        const floorPet = isVisiting
            ? PetInventory.getFloorPet(fl, this.visitingFriend?.ownedPets || null, activeDecorObj)
            : PetInventory.getFloorPet(fl);
        let petHtml = '';
        if (floorPet && floorPet.species) {
            const sp = floorPet.species;
            const dur = 16 + (fl % 3) * 2;
            const delay = -((fl * 3.5) % dur).toFixed(1);
            const facing = sp.facing || 'right';
            const gait = sp.gait || 'trot';
            const isFed = PetInventory.isFed(floorPet);
            const petState = isFed ? 'walking' : 'hungry';
            const statusText = isFed
                ? `🟢 Còn no ${PetInventory.fmtCountdown(PetInventory.getRemainingMs(floorPet))} • 🛡️ Giữ nhà 80%`
                : '🍖 Đang đói lả! Bấm để cho ăn (🛡️ 0% chống trộm)';
            const safeTitle = `${floorPet.displayName} (${floorPet.displaySound}) • ${statusText}`.replace(/"/g, '&quot;');
            const safeName = String(floorPet.displayName).replace(/&/g, '&amp;').replace(/</g, '&lt;');
            const safeInstId = String(floorPet.instanceId).replace(/'/g, '');
            petHtml = `
            <div class="cloud-pet-lane" data-pet-floor="${fl}" data-pet-instance="${safeInstId}" data-pet-code="${sp.code}" data-facing="${facing}" data-gait="${gait}" data-state="${petState}" data-visiting="${isVisiting ? '1' : '0'}">
                <div class="pet-mover" style="animation-duration:${dur}s;animation-delay:${delay}s;">
                    <div class="pet-actor" id="cloud-pet-${fl}"
                         onclick="Game.onPetTap(event, ${fl}, '${safeInstId}', ${isVisiting ? 'true' : 'false'})"
                         title="${safeTitle}">
                        <div class="pet-name-tag">${safeName}</div>
                        <div class="pet-hunger-bubble ${isFed ? 'hidden' : ''}" id="pet-hunger-${fl}">🍖❓</div>
                        <div class="pet-sprite-flip" style="animation-duration:${dur}s;animation-delay:${delay}s;">
                            <img src="${sp.img}" alt="${safeName}" class="pet-sprite" loading="lazy" decoding="async" draggable="false" />
                        </div>
                        <div class="pet-speech-bubble hidden" id="pet-bubble-${fl}"></div>
                    </div>
                </div>
            </div>`;
        }
        const buffParts = decors.map(d => d.shortBuff || d.buff);
        if (floorPet) {
            const isFedNow = PetInventory.isFed(floorPet);
            const fFood = isFedNow && floorPet.foodTier ? PetInventory.findFood(floorPet.foodTier) : null;
            const foodExtra = fFood && (fFood.goldBonus || fFood.expBonus)
                ? ` • +${fFood.goldBonus}% Vàng${fFood.expBonus ? ` +${fFood.expBonus}% EXP` : ''}`
                : '';
            buffParts.push(isFedNow
                ? `🐾 ${floorPet.displayName} (🛡️80%${foodExtra})`
                : `🐾 ${floorPet.displayName} (🍖 Đang đói • 🛡️0%)`);
        }
        const buffSummary = buffParts.length > 0 ? buffParts.join(' • ') : 'Chưa gắn đồ trang trí';
        const hasAnyBuff = buffParts.length > 0;
        return `
            ${Sprites.cloudIsland(fl + 1, false)}
            ${decorHtml}
            ${petHtml}
            <div class="floor-header">
                ${!isVisiting && emptyPotsOnFloor > 0 && this.selectedSeed ? `
                    <button class="btn-glossy btn-green btn-xs" data-action="plant-all" style="margin-left:auto;">
                        🌱 Gieo nhanh
                    </button>
                ` : ''}
            </div>
            <button type="button" class="floor-cloud-badge ${hasAnyBuff ? 'has-buff' : ''}"
                    title="Tầng Mây ${fl + 1} • ${buffSummary}"
                    onclick="Game.toast('☁️ Tầng Mây ${fl + 1}: ${buffSummary}', 'info')">
                ${fl + 1}${hasAnyBuff ? '✨' : ''}
            </button>
            <div class="slots-row">
                ${[...floorSlots].sort((a, b) => Number(a.slot_index) - Number(b.slot_index)).map(s => this.renderSlotHTML(s, isVisiting)).join('')}
            </div>`;
    },

    resolveSlotByCoords(floorId, slotIndex, fallbackSlotId = 0, isVisiting = false) {
        const slots = isVisiting ? (this.visitingFriend?.garden_slots || []) : (this.state?.garden_slots || []);
        const flIdx = Number(floorId) - 1;
        const slIdx = Number(slotIndex);
        if (Number.isInteger(flIdx) && flIdx >= 0 && Number.isInteger(slIdx) && slIdx >= 0) {
            const byCoord = slots.find(s => Number(s.floor_index) === flIdx && Number(s.slot_index) === slIdx);
            if (byCoord) return byCoord;
        }
        return slots.find(s => Number(s.id) === Number(fallbackSlotId)) || null;
    },

    bindGardenDelegation() {
        const container = document.getElementById('floors-container');
        if (!container || container._delegatedBound) return;
        container._delegatedBound = true;
        container.addEventListener('click', (e) => {
            const actBtn = e.target.closest('[data-action]');
            if (actBtn) {
                e.stopPropagation();
                const act = actBtn.dataset.action;
                const parentSlot = actBtn.closest('.pot-slot');
                const isVis = act === 'friend-bug';
                const resolved = parentSlot
                    ? this.resolveSlotByCoords(parentSlot.dataset.floorId, parentSlot.dataset.slotIndex, actBtn.dataset.slotId, isVis)
                    : null;
                const sid = resolved ? Number(resolved.id) : Number(actBtn.dataset.slotId || 0);
                if (act === 'catch-bug') return this.catchBug(sid);
                if (act === 'friend-bug') return this.helpBugVisitedFriend(sid);
                if (act === 'slot-menu') return this.openSlotMenu(sid);
                if (act === 'plant-all') return this.plantAllWithSelected();
                if (act === 'unlock-floor') return this.unlockFloor();
                return;
            }
            const slotEl = e.target.closest('.pot-slot');
            if (slotEl) {
                const mode = slotEl.dataset.clickMode || 'own';
                if (mode === 'none') return;
                const isVis = mode.startsWith('friend-');
                const resolved = this.resolveSlotByCoords(slotEl.dataset.floorId, slotEl.dataset.slotIndex, slotEl.dataset.slotId, isVis);
                const sid = resolved ? Number(resolved.id) : Number(slotEl.dataset.slotId || 0);
                if (!sid) return;
                if (mode === 'friend-steal') return this.stealVisitedFriend(sid);
                if (mode === 'friend-water') return this.helpWaterVisitedFriend(sid);
                if (mode === 'own') return this.onSlotClick(sid, Number(slotEl.dataset.floorId), Number(slotEl.dataset.slotIndex));
            }
        });
    },

    updateBeanstalkHeight() {
        const spine = document.getElementById('beanstalk-spine');
        const container = document.getElementById('floors-container');
        if (!spine || !container) return;
        const existingMid = spine.querySelector('.beanstalk-repeat-mid');
        if (!existingMid) {
            spine.innerHTML = Sprites.beanstalkStack();
        }
        const valley = document.getElementById('valley-base-scene');
        const valleyH = valley ? valley.offsetHeight : 0;
        // Extend center Beanstalk seamlessly from above top floor straight into the upper trunk of the Valley Base roots!
        const totalH = Math.max(container.scrollHeight, container.offsetHeight);
        const targetH = Math.max(280, Math.round(totalH - valleyH * 0.72 + 40));
        spine.style.height = `${targetH}px`;
    },

    scrollToTop() {
        SoundFX.playClick();
        const vp = document.getElementById('garden-viewport');
        if (vp) vp.scrollTo({ top: 0, behavior: 'smooth' });
    },

    scrollToFloor1() {
        SoundFX.playClick();
        const vp = document.getElementById('garden-viewport');
        if (vp) vp.scrollTo({ top: vp.scrollHeight, behavior: 'smooth' });
    },

    // Universal Windowed DOM Virtualization: Mobile keeps 4-5 floors (1 buffer), PC keeps 6-7 floors (2 buffers), max 2 center floors (12 pots) get VIP VFX!
    setupFloorObserver() {
        const vp = document.getElementById('garden-viewport');
        if (!vp || this._windowScrollBound) return;
        this._windowScrollBound = true;
        let scrollRaf = 0;
        vp.addEventListener('scroll', () => {
            if (scrollRaf) return;
            scrollRaf = requestAnimationFrame(() => {
                scrollRaf = 0;
                this.updateVisibleFloorWindow(false);
            });
        }, { passive: true });
    },

    updateVisibleFloorWindow(isInitial = false) {
        const vp = document.getElementById('garden-viewport');
        const container = document.getElementById('floors-container');
        if (!vp || !container) return;
        const floorEls = Array.from(container.querySelectorAll('.cloud-floor[data-floor]'));
        if (!floorEls.length) return;

        const isMobile = window.innerWidth <= 768;
        const bufferCount = isMobile ? 1 : 2;
        const maxHydrated = isMobile ? 5 : 7;
        const vpRect = vp.getBoundingClientRect();
        const vpMid = vpRect.top + vpRect.height * 0.5;

        const isVisiting = !!this.visitingFriend;
        const slots = isVisiting ? (this.visitingFriend?.garden_slots || []) : (this.state?.garden_slots || []);

        // Measure distance of every floor to viewport
        const measured = floorEls.map((el, idx) => {
            const r = el.getBoundingClientRect();
            const inView = r.bottom >= vpRect.top - 40 && r.top <= vpRect.bottom + 40;
            const centerDist = Math.abs((r.top + r.bottom) * 0.5 - vpMid);
            return { el, idx, fl: Number(el.dataset.floor), inView, centerDist };
        });

        let firstVis = measured.findIndex(m => m.inView);
        let lastVis = -1;
        for (let i = measured.length - 1; i >= 0; i--) {
            if (measured[i].inView) { lastVis = i; break; }
        }
        // Fallback before layout settles: hydrate bottommost floors (Floor 1 upward)
        if (firstVis === -1) {
            lastVis = measured.length - 1;
            firstVis = Math.max(0, lastVis - (maxHydrated - 1));
        }

        let startIdx = Math.max(0, firstVis - bufferCount);
        let endIdx = Math.min(measured.length - 1, lastVis + bufferCount);
        // Enforce strict window ceiling (max 5 on mobile, max 7 on PC)
        if (endIdx - startIdx + 1 > maxHydrated) {
            const centerIdx = Math.round((firstVis + lastVis) / 2);
            const half = Math.floor((maxHydrated - 1) / 2);
            startIdx = Math.max(0, centerIdx - half);
            endIdx = Math.min(measured.length - 1, startIdx + maxHydrated - 1);
        }

        // Only the 2 centermost visible floors (max 12 pots!) get PC VIP SVG VFX
        const focusSet = new Set(
            [...measured]
                .filter(m => m.idx >= startIdx && m.idx <= endIdx)
                .sort((a, b) => a.centerDist - b.centerDist)
                .slice(0, 2)
                .map(m => m.fl)
        );

        const nextHydrated = new Set();
        for (const m of measured) {
            const shouldHydrate = m.idx >= startIdx && m.idx <= endIdx;
            const isHydrated = m.el.dataset.hydrated === '1';
            m.el.classList.toggle('floor-in-focus', shouldHydrate && focusSet.has(m.fl));
            m.el.classList.toggle('offscreen-paused', !m.inView && !shouldHydrate);

            if (shouldHydrate) {
                nextHydrated.add(m.fl);
                if (!isHydrated) {
                    m.el.innerHTML = this.renderFloorInnerHTML(m.fl, slots, isVisiting);
                    m.el.dataset.hydrated = '1';
                    m.el.classList.remove('cloud-floor-virtual');
                    // Re-attach preserved pet DOM node if available (prevents walk reset!)
                    if (this._preservedPets && this._preservedPets.size > 0) {
                        const lane = m.el.querySelector('.cloud-pet-lane[data-pet-floor][data-pet-instance]');
                        if (lane) {
                            const key = `${lane.dataset.petFloor}:${lane.dataset.petInstance}:${lane.dataset.visiting || '0'}`;
                            const liveEl = this._preservedPets.get(key);
                            if (liveEl) {
                                lane.replaceWith(liveEl);
                                this._preservedPets.delete(key);
                            }
                        }
                    }
                }
            } else if (isHydrated) {
                m.el.innerHTML = '';
                m.el.dataset.hydrated = '0';
                m.el.classList.add('cloud-floor-virtual', 'offscreen-paused');
            }
        }
        this._hydratedFloors = nextHydrated;
        if (isInitial) this._preservedPets = null;
    },

    renderSlotHTML(slot, isVisiting) {
        const floorId = Number(slot.floor_index) + 1;
        const slotIdx = Number(slot.slot_index);
        const potObj = slot.pot_code ? this.getPot(slot.pot_code) : null;
        if (!potObj) {
            return `
            <div class="garden-slot pot-slot" data-slot-id="${slot.id}" data-floor-id="${floorId}" data-slot-index="${slotIdx}" data-click-mode="${isVisiting ? 'none' : 'own'}" title="${isVisiting ? `Tầng ${floorId} • Ô trống` : `Tầng ${floorId} - Ô ${slotIdx + 1}: Bấm để đặt chậu cây`}">
                <div class="slot-empty-pad">${isVisiting ? '☁️' : '+'}</div>
                <span style="font-size:11px;font-weight:800;color:#0369a1;pointer-events:none;">${isVisiting ? 'Trống' : 'Đặt Chậu'}</span>
            </div>`;
        }

        const plantObj = slot.plant_code ? this.getPlant(slot.plant_code) : null;
        const g = this.getSlotGrowth(slot);

        let timerHtml = '';
        if (plantObj) {
            if (isVisiting && g.ready) {
                timerHtml = slot.stolen_once
                    ? `<div class="slot-timer-pill" style="background:rgba(100,116,139,0.85);">✓ Đã hái</div>`
                    : `<div class="slot-timer-pill steal-pill" data-slot-timer="${slot.id}">🖐️ Hái trộm!</div>`;
            } else {
                timerHtml = g.ready
                    ? `<div class="slot-timer-pill ready" data-slot-timer="${slot.id}">✨ Thu hoạch!</div>`
                    : `<div class="slot-timer-pill" data-slot-timer="${slot.id}">⏱ ${this.fmtTime(g.remaining)}</div>`;
            }
        } else if (!isVisiting) {
            timerHtml = `<div class="slot-timer-pill" style="background:rgba(120,75,30,0.72);">${potObj ? potObj.name.replace('Chậu ', '') : 'Trống'}</div>`;
        }

        // STRICT RULE: Only show bug if slot has BOTH an active plant AND has_bug!
        const bugHtml = (plantObj && slot.has_bug)
            ? (isVisiting
                ? `<button class="slot-bug-btn" data-action="friend-bug" data-slot-id="${slot.id}" title="Bấm bắt sâu hộ bạn bè (+30 Vàng & +15 EXP)!">${Sprites.bug(slot.bug_type || 'caterpillar', 42)}</button>`
                : `<button class="slot-bug-btn" data-action="catch-bug" data-slot-id="${slot.id}" title="Bấm để bắt sâu/bọ nhận thưởng!">${Sprites.bug(slot.bug_type || 'caterpillar', 42)}</button>`)
            : '';

        const potGearHtml = (!isVisiting && !slot.plant_code)
            ? `<button class="slot-gear-btn" data-action="slot-menu" data-slot-id="${slot.id}" title="Nâng cấp / Cất chậu">⚙️</button>`
            : '';

        const isWateredGrowing = Boolean(slot.watered && plantObj && !g.ready);

        const clickMode = isVisiting
            ? (plantObj ? (g.ready ? 'friend-steal' : 'friend-water') : 'none')
            : 'own';

        return `
        <div class="garden-slot pot-slot ${isWateredGrowing ? 'is-watered' : ''}" data-slot-id="${slot.id}" data-floor-id="${floorId}" data-slot-index="${slotIdx}" data-click-mode="${clickMode}">
            <div class="slot-visual">
                ${bugHtml}
                ${potGearHtml}
                ${plantObj ? `<div class="slot-plant-wrap">${Sprites.plant(plantObj, g.stage, 84)}</div>` : ''}
                <div class="slot-pot-wrap">
                    ${Sprites.pot(potObj, slot.pot_level || 0, 76)}
                </div>
                ${timerHtml}
            </div>
        </div>`;
    },

    onTick(ts = 0) {
        if (!this.state || document.hidden) return;
        let readyHarvest = 0;
        const hydrated = this._hydratedFloors;

        for (const slot of this.state.garden_slots) {
            if (!slot.plant_code) continue;
            const g = this.getSlotGrowth(slot);
            if (g.ready) readyHarvest++;

            // Skip DOM updates for floors outside the active sliding window!
            if (hydrated && hydrated.size > 0 && !hydrated.has(slot.floor_index)) continue;

            const prev = this._slotCache[slot.id] || {};
            const nextText = g.ready ? '✨ Thu hoạch!' : `⏱ ${this.fmtTime(g.remaining)}`;

            // Dirty-check 1: only update timer text/class if changed
            if (prev.text !== nextText || prev.ready !== g.ready) {
                const el = document.querySelector(`[data-slot-timer="${slot.id}"]`);
                if (el) {
                    el.textContent = nextText;
                    if (g.ready && !el.classList.contains('ready')) el.classList.add('ready');
                }
                if (g.ready) {
                    const slotWrap = document.querySelector(`.garden-slot[data-slot-id="${slot.id}"]`);
                    if (slotWrap) slotWrap.classList.remove('is-watered');
                }
            }

            // Dirty-check 2: only swap the individual slot's plant sprite when stage transitions (0->1->2->3)
            if (prev.stage !== undefined && prev.stage !== g.stage) {
                const slotEl = document.querySelector(`[data-slot-id="${slot.id}"] .slot-plant-wrap`);
                if (slotEl) {
                    slotEl.innerHTML = Sprites.plant(this.getPlant(slot.plant_code), g.stage, 84);
                }
            }

            this._slotCache[slot.id] = { text: nextText, ready: g.ready, stage: g.stage };
        }

        // Dirty-check harvest badge
        const bh = document.getElementById('badge-harvest');
        if (bh && this._lastReadyHarvest !== readyHarvest) {
            this._lastReadyHarvest = readyHarvest;
            bh.textContent = readyHarvest;
            bh.classList.toggle('hidden', readyHarvest === 0);
        }

        // Sync hungry/fed state for visible pets on 1Hz tick + live countdown in Feed Pet modal
        document.querySelectorAll('.cloud-pet-lane[data-pet-instance]').forEach(lane => {
            const isVis = lane.dataset.visiting === '1';
            const inst = isVis
                ? PetInventory.getByInstanceId(lane.dataset.petInstance, this.visitingFriend?.ownedPets || null, this.visitingFriend?.decor || {})
                : PetInventory.getByInstanceId(lane.dataset.petInstance);
            if (!inst) return;
            const fed = PetInventory.isFed(inst);
            const fl = lane.dataset.petFloor;
            const hb = document.getElementById(`pet-hunger-${fl}`);
            if (!fed && lane.dataset.state !== 'hungry') {
                lane.dataset.state = 'hungry';
                if (hb) hb.classList.remove('hidden');
            } else if (fed && lane.dataset.state === 'hungry') {
                lane.dataset.state = 'walking';
                if (hb) hb.classList.add('hidden');
            }
        });
        if (this.activeModal === 'pet_feed' && this._activeFeedPetId) {
            const el = document.getElementById('pet-feed-countdown');
            const inst = PetInventory.getByInstanceId(this._activeFeedPetId);
            if (el && inst) {
                const rem = PetInventory.getRemainingMs(inst);
                el.textContent = rem > 0 ? `Còn no: ${PetInventory.fmtCountdown(rem)}` : 'Đang đói lả!';
            }
        }

        // Update live machine modal timers once per second when open
        if (this.activeModal === 'machines' && ts - this.lastMachineModalTs >= 1000) {
            this.lastMachineModalTs = ts;
            this.renderModalContent();
        }
    },

    async onSlotClick(slotId, floorId = null, slotIndex = null) {
        const slot = (floorId !== null && slotIndex !== null)
            ? this.resolveSlotByCoords(floorId, slotIndex, slotId, false)
            : this.state.garden_slots.find(s => Number(s.id) === Number(slotId));
        if (!slot) return;

        // 1. No valid pot -> open pot picker with explicit floorId & slotIndex
        if (!slot.pot_code || !this.getPot(slot.pot_code)) {
            this.openPotPicker(slot.id, Number(slot.floor_index) + 1, Number(slot.slot_index));
            return;
        }

        // 2. Empty pot -> if quick seed selected, plant immediately! Else open slot menu
        if (!slot.plant_code) {
            if (this.selectedSeed) {
                await this.plantSeed(slot.id, this.selectedSeed, false);
            } else {
                this.openSlotMenu(slot.id);
            }
            return;
        }

        // 3. Blooming plant -> harvest immediately!
        const g = this.getSlotGrowth(slot);
        if (g.ready) {
            await this.harvestSlot(slot.id);
            return;
        }

        // 4. Growing plant -> open care menu (water, fertilize, instant, upgrade)
        this.openSlotMenu(slot.id);
    },

    async plantSeed(slotId, plantCode, plantAll = false) {
        try {
            const res = await API.post('/api/garden/plant', { slot_id: slotId, plant_code: plantCode, plant_all: plantAll });
            SoundFX.playPlant();
            if (slotId) this.spawnFloatText(slotId, '🌱 Đã gieo hạt!');
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async plantAllWithSelected() {
        if (!this.selectedSeed) {
            this.toast('Hãy chọn 1 loại hạt giống ở thanh dưới trước!', 'info');
            return;
        }
        await this.plantSeed(0, this.selectedSeed, true);
    },

    async harvestSlot(slotId) {
        try {
            if (window.CloudSync) CloudSync._bugGuardUntil = Date.now() + 6000;
            const res = await API.post('/api/garden/harvest', { slot_id: slotId, harvest_all: false });
            SoundFX.playHarvest();
            this.spawnFloatText(slotId, `✨ +${res.level_info?.exp_gained || 10} EXP`);
            this.spawnFlyToHUD(slotId, 'assets/ui/icon_exp.png?v=202612301516', 'hud-exp-pill');
            this.spawnFlyToHUD(slotId, 'assets/ui/icon_gold.png?v=202612301516', 'hud-gold-pill');
            this.applyState(res.state);
            if (window.CloudSync && CloudSync.ready) CloudSync.pushNow(this.state);
            this.toast(res.message);
            if (res.level_info?.leveled_up) {
                SoundFX.playLevelUp();
                this.toast(`🎉 LÊN CẤP ${res.level_info.new_level}! Thưởng +${res.level_info.bonus_gold}🪙 & +${res.level_info.bonus_diamonds}💎!`, 'info');
            }
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async waterAll() {
        const now = this.nowSec();
        const targets = (this.state?.garden_slots || []).filter(s =>
            s.plant_code && !s.watered && now < (s.planted_at || 0) + (s.grow_duration || 0)
        );
        if (targets.length === 0) {
            this.toast('Không có cây nào đang lớn cần tưới nước!', 'info');
            return;
        }
        let count = 0;
        let lastState = null;
        const wateredIds = [];
        for (const s of targets) {
            try {
                const res = await API.post('/api/garden/water', { slot_id: s.id });
                lastState = res.state;
                wateredIds.push(s.id);
                count++;
            } catch (e) {}
        }
        if (count > 0) {
            SoundFX.playWater();
            if (lastState) this.applyState(lastState);
            wateredIds.slice(0, 12).forEach((sid, idx) => {
                setTimeout(() => {
                    this.spawnWaterSplash(sid);
                    this.spawnFloatText(sid, '💧 -20% thời gian!');
                }, idx * 70);
            });
            this.toast(`💧 Đã tưới nước cho ${count} chậu cây!`);
        }
    },

    async harvestAll() {
        try {
            if (window.CloudSync) CloudSync._bugGuardUntil = Date.now() + 6000;
            const now = this.nowSec();
            const readyIds = (this.state?.garden_slots || [])
                .filter(s => s.plant_code && now >= (s.planted_at || 0) + (s.grow_duration || 0))
                .map(s => s.id);
            const res = await API.post('/api/garden/harvest', { harvest_all: true });
            readyIds.slice(0, 6).forEach((sid, idx) => {
                setTimeout(() => {
                    SoundFX.playHarvest();
                    this.spawnFlyToHUD(sid, 'assets/ui/icon_exp.png?v=202612301516', 'hud-exp-pill');
                    this.spawnFlyToHUD(sid, 'assets/ui/icon_gold.png?v=202612301516', 'hud-gold-pill');
                }, idx * 80);
            });
            if (readyIds.length === 0) SoundFX.playHarvest();
            this.applyState(res.state);
            if (window.CloudSync && CloudSync.ready) CloudSync.pushNow(this.state);
            this.toast(res.message);
            if (res.level_info?.leveled_up) {
                SoundFX.playLevelUp();
                this.toast(`🎉 LÊN CẤP ${res.level_info.new_level}! Thưởng +${res.level_info.bonus_gold}🪙 & +${res.level_info.bonus_diamonds}💎!`, 'info');
            }
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async catchBug(slotId) {
        try {
            // Immediately remove bug visually & set Firebase sync guard so stale snapshots cannot revert it!
            const localSlot = (this.state?.garden_slots || []).find(s => Number(s.id) === Number(slotId));
            if (localSlot) {
                localSlot.has_bug = 0;
                localSlot.bug_type = null;
                this.patchSlotDOM(localSlot, false);
            }
            if (window.CloudSync) CloudSync._bugGuardUntil = Date.now() + 6000;
            const res = await API.post('/api/garden/catch-bug', { slot_id: slotId });
            SoundFX.playHarvest();
            this.spawnFloatText(slotId, '✨ Bắt sâu thành công!');
            this.spawnFlyToHUD(slotId, 'assets/ui/icon_gold.png?v=202612301516', 'hud-gold-pill');
            this.spawnFlyToHUD(slotId, 'assets/ui/icon_exp.png?v=202612301516', 'hud-exp-pill');
            this.applyState(res.state);
            if (window.CloudSync && CloudSync.ready) CloudSync.pushNow(this.state);
            this.toast(res.message);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async catchAllBugs() {
        const bugSlots = (this.state?.garden_slots || []).filter(s => Boolean(s.plant_code && s.has_bug));
        if (bugSlots.length === 0) {
            this.toast('Hiện chưa có sâu/bọ nào trên vườn!', 'info');
            return;
        }
        try {
            // Optimistically clear all bugs visually & guard Firebase sync
            for (const s of bugSlots) {
                s.has_bug = 0;
                s.bug_type = null;
                this.patchSlotDOM(s, false);
                this.spawnFloatText(s.id, '🦋 +Vàng & Đá!');
                this.spawnFlyToHUD(s.id, 'assets/ui/icon_gold.png?v=202612301516', 'hud-gold-pill');
            }
            if (window.CloudSync) CloudSync._bugGuardUntil = Date.now() + 6000;
            const res = await API.post('/api/garden/catch-bug', { catch_all: true });
            SoundFX.playFanfare();
            this.applyState(res.state);
            if (window.CloudSync && CloudSync.ready) CloudSync.pushNow(this.state);
            this.toast(res.message || `🥅 Đã dùng vợt bắt sạch ${bugSlots.length} sâu/bọ trên vườn!`);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async unlockFloor() {
        try {
            const res = await API.post('/api/garden/unlock-floor', {});
            SoundFX.playLevelUp();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    // ================= SLOT POPUP MODALS =================
    openPotPicker(slotId, floorId = null, slotIndex = null) {
        const slot = (floorId !== null && slotIndex !== null)
            ? this.resolveSlotByCoords(floorId, slotIndex, slotId, false)
            : this.state.garden_slots.find(s => Number(s.id) === Number(slotId));
        if (!slot) return;
        const realFloorId = Number(slot.floor_index) + 1;
        const realSlotIdx = Number(slot.slot_index);
        const myPots = (this.state.inventory || []).filter(i => i.item_type === 'pot' && i.quantity > 0);
        this.activeModal = null;
        document.getElementById('modal-title').innerHTML = `<img src="assets/sprites/pot_royal_gold.png?v=202612301516" alt="" class="ui-inline-icon" /> Đặt Chậu Lên Tầng Mây ${realFloorId} (Ô ${realSlotIdx + 1})`;
        let body = '';
        if (myPots.length === 0) {
            body = `
            <div style="text-align:center;padding:20px;">
                <p style="font-weight:800;margin-bottom:12px;">Kho của bạn hiện chưa có chậu trống nào!</p>
                <button class="btn-glossy btn-amber" onclick="Game.openModal('shop')">🛒 Mở Cửa Hàng Mua Chậu</button>
            </div>`;
        } else {
            body = `<div class="cards-grid">` + myPots.map(item => {
                const pot = this.getPot(item.item_code);
                return `
                <div class="item-card">
                    <div class="item-card-top">
                        ${Sprites.pot(pot, 0, 56)}
                        <div>
                            <div class="item-card-title">${pot ? pot.name : item.item_code}</div>
                            <div class="item-card-sub">Trong kho: <strong>x${item.quantity}</strong></div>
                        </div>
                    </div>
                    <div class="item-tags">
                        <span class="tag tag-green">⚡ +${pot?.speed_bonus || 0}% Tốc độ</span>
                        <span class="tag tag-blue">⭐ +${pot?.exp_bonus || 0}% EXP</span>
                        <span class="tag tag-amber"><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />+${pot?.gold_bonus || 0}% Vàng</span>
                    </div>
                    <button class="btn-glossy btn-green btn-sm" onclick="Game.placePot(${slot.id}, '${item.item_code}', ${realFloorId}, ${realSlotIdx})">Đặt Vào Tầng ${realFloorId} - Ô ${realSlotIdx + 1}</button>
                </div>`;
            }).join('') + `</div>`;
        }
        document.getElementById('modal-body').innerHTML = body;
        document.getElementById('modal-backdrop').classList.remove('hidden');
    },

    async placePot(slotId, potCode, floorId = null, slotIndex = null) {
        try {
            const slot = (floorId !== null && slotIndex !== null)
                ? this.resolveSlotByCoords(floorId, slotIndex, slotId, false)
                : this.state.garden_slots.find(s => Number(s.id) === Number(slotId));
            const targetId = slot ? Number(slot.id) : Number(slotId);
            const payload = { slot_id: targetId, pot_code: potCode };
            if (slot) {
                payload.floor_index = Number(slot.floor_index);
                payload.slot_index = Number(slot.slot_index);
            } else if (floorId !== null && slotIndex !== null) {
                payload.floor_index = Number(floorId) - 1;
                payload.slot_index = Number(slotIndex);
            }
            const res = await API.post('/api/garden/place-pot', payload);
            SoundFX.playPlant();
            this.closeModal();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    openSlotMenu(slotId) {
        const slot = this.state.garden_slots.find(s => s.id === slotId);
        if (!slot) return;
        const pot = this.getPot(slot.pot_code);
        const plant = slot.plant_code ? this.getPlant(slot.plant_code) : null;
        const g = this.getSlotGrowth(slot);
        const cfg = this.state.config;
        const curLvl = slot.pot_level || 0;
        const maxLvl = Number(cfg.pot_upgrade_max_level || 5);
        const upGold = Number(cfg.pot_upgrade_base_cost || 250) * (curLvl + 1);
        const upStone = curLvl + 1;
        const baseRate = Math.max(25, Number(cfg.pot_upgrade_base_rate || 85) - curLvl * 12);
        const haveFert = this.getInvQty('special', 'fertilizer');
        const haveStone = this.getInvQty('special', 'upgrade_stone');
        const haveCharm = this.getInvQty('special', 'lucky_charm');

        this.activeModal = null;
        document.getElementById('modal-title').innerHTML = `<img src="assets/sprites/pot_royal_gold.png?v=202612301516" alt="" class="ui-inline-icon" /> ${pot?.name || 'Chậu Cây'} ${curLvl > 0 ? `(+${curLvl})` : ''}`;

        let plantSection = '';
        if (plant) {
            plantSection = `
            <div class="item-card" style="margin-bottom:14px;">
                <div class="item-card-top">
                    ${Sprites.plant(plant, g.stage, 64)}
                    <div style="flex:1;">
                        <div class="item-card-title">${plant.name}</div>
                        <div class="item-card-sub">${g.ready ? '✨ Đã chín! Sẵn sàng thu hoạch!' : `⏱ Còn lại: ${this.fmtTime(g.remaining)}`}</div>
                    </div>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;">
                    ${!g.ready && !slot.watered ? `<button class="btn-glossy btn-blue btn-sm" onclick="Game.slotAction('water', ${slotId})">💧 Tưới Nước (-${cfg.water_speedup_percent}% thời gian)</button>` : ''}
                    ${!g.ready ? `<button class="btn-glossy btn-green btn-sm" onclick="Game.slotAction('fertilize', ${slotId})">🧪 Bón Phân (Có: ${haveFert})</button>` : ''}
                    ${!g.ready ? `<button class="btn-glossy btn-purple btn-sm" onclick="Game.slotAction('instant-grow', ${slotId})">💎 Chín Ngay (1💎)</button>` : ''}
                    ${g.ready ? `<button class="btn-glossy btn-amber btn-sm" onclick="Game.harvestSlot(${slotId}); Game.closeModal()">🧺 Thu Hoạch Ngay</button>` : ''}
                </div>
            </div>`;
        } else {
            plantSection = `
            <div class="item-card" style="margin-bottom:14px;">
                <div class="item-card-title">🌱 Gieo Hạt Vào Chậu Này</div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
                    ${this.state.catalog.plants.filter(p => this.state.user.level >= p.unlock_level).slice(0, 8).map(p => `
                        <button class="btn-glossy btn-green btn-xs" onclick="Game.plantSeed(${slotId}, '${p.code}'); Game.closeModal()">
                            ${p.name} (<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${p.seed_price})
                        </button>
                    `).join('')}
                </div>
            </div>`;
        }

        const upgradeSection = `
        <div class="item-card">
            <div class="forge-stage">
                <div id="forge-pot-halo" class="forge-pot-halo">
                    ${Sprites.pot(pot, curLvl, 68)}
                </div>
                <div>
                    <div class="item-card-title">🔨 Lò Ghép & Cường Hóa Chậu (+${curLvl} → +${Math.min(maxLvl, curLvl + 1)})</div>
                    <div class="item-card-sub">Mỗi cấp cộng thêm +4% tốc độ lớn, +6% EXP, +5% Vàng!</div>
                    <div class="item-tags" style="margin-top:4px;">
                        <span class="tag tag-green">⚡ Tổng tốc độ: +${(pot?.speed_bonus || 0) + curLvl * 4}%</span>
                        <span class="tag tag-blue">⭐ Tổng EXP: +${(pot?.exp_bonus || 0) + curLvl * 6}%</span>
                        <span class="tag tag-amber"><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />Tổng Vàng: +${(pot?.gold_bonus || 0) + curLvl * 5}%</span>
                    </div>
                </div>
            </div>
            ${curLvl < maxLvl ? `
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;font-weight:800;color:#6b3b1f;margin:8px 0;">
                    <span>Chi phí: <strong><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${upGold}</strong></span>
                    <span style="display:inline-flex;align-items:center;gap:4px;">
                        <img src="assets/ui/item_star_stone.png?v=202612301516" width="22" height="22" alt="Đá" />
                        <strong>${upStone} Đá Sao</strong> (Có: ${haveStone})
                    </span>
                    <span>• Tỉ lệ: <strong>${baseRate}%</strong></span>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                    <button class="btn-glossy btn-amber btn-sm" onclick="Game.upgradePot(${slotId}, false)">🔨 Nâng Cấp Thường (${baseRate}%)</button>
                    <button class="btn-glossy btn-purple btn-sm" onclick="Game.upgradePot(${slotId}, true)">
                        <img src="assets/ui/item_magic_dust.png?v=202612301516" width="20" height="20" alt="Bụi phép" />
                        Dùng Bụi Phép (+20% • Có: ${haveCharm})
                    </button>
                </div>
            ` : `<div class="tag tag-purple">🏆 Chậu đã đạt cấp cường hóa tối đa!</div>`}
            ${!plant ? `<div style="margin-top:10px;border-top:1px dashed #e5c48c;padding-top:10px;">
                <button class="btn-cloud btn-xs" onclick="Game.removePot(${slotId})">📦 Cất Chậu Về Kho</button>
            </div>` : ''}
        </div>`;

        document.getElementById('modal-body').innerHTML = plantSection + upgradeSection;
        document.getElementById('modal-backdrop').classList.remove('hidden');
    },

    async slotAction(action, slotId) {
        try {
            const res = await API.post(`/api/garden/${action}`, { slot_id: slotId });
            if (action === 'water') {
                SoundFX.playWater();
                this.closeModal();
                this.applyState(res.state);
                this.spawnWaterSplash(slotId);
                this.spawnFloatText(slotId, '💧 -20% thời gian!');
                this.toast(res.message);
                return;
            }
            SoundFX.playHarvest();
            this.applyState(res.state);
            this.toast(res.message);
            this.openSlotMenu(slotId);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async upgradePot(slotId, useCharm) {
        try {
            const res = await API.post('/api/garden/upgrade-pot', { slot_id: slotId, use_charm: useCharm });
            if (res.success) SoundFX.playFanfare();
            else SoundFX.playError();
            this.applyState(res.state);
            this.toast(res.message, res.success ? 'success' : 'error');
            this.openSlotMenu(slotId);
            if (res.success) {
                const halo = document.getElementById('forge-pot-halo');
                if (halo) {
                    halo.classList.add('forge-success');
                    setTimeout(() => halo.classList.remove('forge-success'), 1500);
                }
            }
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async removePot(slotId) {
        try {
            const res = await API.post('/api/garden/remove-pot', { slot_id: slotId });
            SoundFX.playClick();
            this.closeModal();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    // ================= MAIN FEATURE MODALS =================
    openModal(type, subTab = null) {
        SoundFX.playClick();
        this.activeModal = type;
        if (subTab) this.activeSubTab = subTab;
        else if (type === 'shop') this.activeSubTab = 'pots';
        else if (type === 'warehouse') this.activeSubTab = 'crops';
        this.renderModalContent();
        document.getElementById('modal-backdrop').classList.remove('hidden');
        this.updatePausedClass();
    },

    closeModal() {
        this.activeModal = null;
        document.getElementById('modal-backdrop').classList.add('hidden');
        this.updatePausedClass();
    },

    closeModalOnBackdrop(e) {
        if (e.target.id === 'modal-backdrop') this.closeModal();
    },

    renderModalContent() {
        const titleEl = document.getElementById('modal-title');
        const bodyEl = document.getElementById('modal-body');
        if (!this.state) return;

        switch (this.activeModal) {
            case 'pet_feed':
                if (this._activeFeedPetId) this.openPetFeedModal(this._activeFeedPetId);
                return;
            case 'shop':
                titleEl.textContent = '🛒 Cửa Hàng Khu Vườn Trên Mây';
                bodyEl.innerHTML = this.buildShopHTML();
                break;
            case 'warehouse':
                titleEl.textContent = `🎒 Kho Chứa (${this.state.warehouse_used} / ${this.state.user.warehouse_capacity})`;
                bodyEl.innerHTML = this.buildWarehouseHTML();
                break;
            case 'machines':
                titleEl.textContent = '⚙️ Xưởng Máy Chế Biến Trên Mây';
                bodyEl.innerHTML = this.buildMachinesHTML();
                break;
            case 'orders':
                titleEl.textContent = '🎈 Đơn Hàng & Khinh Khí Cầu Hoàng Gia';
                bodyEl.innerHTML = this.buildOrdersHTML();
                break;
            case 'market':
                titleEl.textContent = '🏪 Chợ Trời / Sạp Hàng Trên Mây';
                bodyEl.innerHTML = this.buildMarketHTML();
                break;
            case 'friends':
                titleEl.textContent = '👥 Danh Sách Nhà Vườn & Ghé Thăm Bạn Bè';
                bodyEl.innerHTML = this.buildFriendsHTML();
                this.loadCloudFriends();
                break;
            case 'leaderboard':
                titleEl.textContent = '🏆 Bảng Xếp Hạng Nhà Vườn Trên Mây';
                bodyEl.innerHTML = this.buildLeaderboardHTML();
                this.loadCloudFriends();
                break;
            case 'sync':
                titleEl.textContent = '☁️ Tài Khoản Đám Mây & Đồng Bộ PC ↔ iPhone';
                bodyEl.innerHTML = this.buildSyncHTML();
                break;
            case 'daily':
                titleEl.textContent = '🗓️ Lịch Điểm Danh Hàng Ngày';
                bodyEl.innerHTML = this.buildDailyHTML();
                if (window.CloudSync && CloudSync.ready && CloudSync.gardenId) {
                    CloudSync.fetchAttendance(CloudSync.gardenId).then(a => {
                        if (JSON.stringify(a) !== JSON.stringify(this.attendance)) this.onAttendanceUpdate(a);
                    });
                }
                break;
            case 'quests':
                titleEl.textContent = '📋 Nhiệm Vụ Hàng Ngày';
                bodyEl.innerHTML = this.buildQuestsHTML();
                break;
            case 'wheel':
                titleEl.textContent = '🎡 Vòng Quay May Mắn Trên Mây';
                bodyEl.innerHTML = this.buildWheelHTML();
                break;
            case 'mailbox':
                titleEl.textContent = '📬 Hộp Thư Quà Tặng';
                bodyEl.innerHTML = this.buildMailboxHTML();
                break;
        }
    },

    onMailboxUpdate(mails) {
        this.mailboxList = Array.isArray(mails) ? mails : [];
        const unclaimed = this.mailboxList.filter(m => !m.claimed).length;
        const badge = document.getElementById('badge-mailbox');
        const btn = document.getElementById('btn-hud-mailbox');
        if (badge) {
            badge.textContent = unclaimed;
            badge.classList.toggle('hidden', unclaimed === 0);
        }
        if (btn) btn.classList.toggle('has-unread', unclaimed > 0);
        if (this.activeModal === 'mailbox') {
            this.renderModalContent();
        }
    },

    _renderMailItemArt(m) {
        if (m.itemType === 'blind_bag') {
            return `<img src="assets/ui/blind_bag.png?v=202612301516" alt="Túi Mù" style="width:48px;height:48px;object-fit:contain;" />`;
        }
        if (m.itemType === 'currency') {
            return m.itemId === 'diamonds'
                ? this._diamondIconSVG(46)
                : `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" style="width:44px;height:44px;object-fit:contain;" />`;
        }
        if (m.itemType === 'pot') {
            const p = this.getPot(m.itemId);
            return Sprites.pot(p || { code: m.itemId, name: m.itemName }, 0, 50);
        }
        if (m.itemType === 'crop' || m.itemType === 'seed') {
            const pl = this.getPlant(m.itemId);
            return Sprites.plant(pl || { code: m.itemId, name: m.itemName }, 3, 46);
        }
        if (m.itemType === 'pet') {
            const sp = PetInventory.findSpecies(m.itemId);
            const src = sp ? sp.img : 'assets/ui/icon_mailbox.png?v=202612301516';
            return `<img src="${src}" alt="${m.customName || m.itemName}" style="width:48px;height:48px;object-fit:contain;" />`;
        }
        if (m.itemType === 'pet_food') {
            const fd = PetInventory.findFood(m.itemId);
            const src = fd ? fd.img : 'assets/items/pet_food_basic.png?v=202612301516';
            return `<img src="${src}" alt="${m.itemName || 'Thức ăn thú'}" style="width:48px;height:48px;object-fit:contain;" />`;
        }
        if (m.itemType === 'decor') {
            const d = DECOR_CATALOG.find(x => x.code === m.itemId);
            const src = d ? d.img : 'assets/ui/icon_mailbox.png?v=202612301516';
            return `<img src="${src}" alt="${m.itemName}" style="width:48px;height:48px;object-fit:contain;" />`;
        }
        return Sprites.itemIcon(m.itemType, m.itemId, this.state?.catalog, 44);
    },

    buildMailboxHTML() {
        const list = this.mailboxList || [];
        const unclaimed = list.filter(m => !m.claimed);
        const claimed = list.filter(m => m.claimed);
        const fmtDate = (ts) => {
            if (!ts) return '';
            const d = new Date(ts);
            return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
        };

        let html = `
        <div class="mailbox-topbar">
            <div style="font-size:13px;font-weight:800;color:#78350f;">
                📬 Chưa nhận: <strong>${unclaimed.length}</strong> • Đã nhận: <strong>${claimed.length}</strong>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${unclaimed.length > 0 ? `<button id="btn-claim-all-mail" class="btn-glossy btn-green btn-sm" onclick="Game.claimAllMails()">🎁 Nhận Tất Cả (${unclaimed.length})</button>` : ''}
                ${claimed.length > 0 ? `<button class="btn-glossy btn-cloud btn-sm" onclick="Game.clearClaimedMails()">🗑️ Xóa Thư Đã Nhận</button>` : ''}
            </div>
        </div>`;

        if (list.length === 0) {
            return html + `<div style="text-align:center;padding:34px 12px;color:#7c5233;font-weight:800;">
                <img src="assets/ui/icon_mailbox.png?v=202612301516" alt="" style="width:68px;height:68px;object-fit:contain;opacity:0.75;margin-bottom:8px;" /><br/>
                Hộp thư hiện đang trống! Quà tặng từ Quản Trị Viên và Túi Mù bạn bè sẽ xuất hiện tại đây.
            </div>`;
        }

        html += `<div class="mailbox-list">` + list.map(m => {
            const mailItems = (Array.isArray(m.items) && m.items.length > 0)
                ? m.items
                : [{ itemType: m.itemType, itemId: m.itemId, itemName: m.itemName, amount: m.amount, customName: m.customName, customSound: m.customSound }];
            const isMulti = mailItems.length > 1;
            const firstItem = mailItems[0];
            const renderItemChip = (it) => {
                const isPet = it.itemType === 'pet';
                const displayItem = isPet && it.customName ? it.customName : (it.itemName || it.itemId);
                const qtyLabel = (it.itemType === 'pet' || it.itemType === 'decor' || it.itemType === 'blind_bag')
                    ? ''
                    : ` x${Number(it.amount || 1).toLocaleString('vi-VN')}`;
                return `
                <div class="mail-bundle-chip">
                    <span class="mail-chip-art">${this._renderMailItemArt(it)}</span>
                    <span><strong>${displayItem}${qtyLabel}</strong>${isPet && it.customSound ? ` <span class="pet-sound-chip">"${it.customSound}"</span>` : ''}</span>
                </div>`;
            };
            return `
            <div class="mail-card ${m.claimed ? 'claimed' : ''}">
                ${!isMulti ? `<div class="mail-card-art">${this._renderMailItemArt(firstItem)}</div>` : ''}
                <div class="mail-card-info">
                    <div class="mail-card-head">
                        <strong>${m.title || '🎁 Quà Tặng'}</strong>
                        <span class="mail-time">${fmtDate(m.createdAt)}</span>
                    </div>
                    <div class="mail-sender">Từ: <strong>${m.sender || 'Quản Trị Viên (Admin)'}</strong></div>
                    ${m.message ? `<div class="mail-note">"${m.message}"</div>` : ''}
                    ${isMulti
                        ? `<div class="mail-bundle-list">${mailItems.map(renderItemChip).join('')}</div>`
                        : `<div class="mail-reward-pill">
                            <span>🎁 <strong>${(firstItem.itemType === 'pet' && firstItem.customName) ? firstItem.customName : (firstItem.itemName || firstItem.itemId)}${(firstItem.itemType === 'pet' || firstItem.itemType === 'decor' || firstItem.itemType === 'blind_bag') ? '' : ` x${Number(firstItem.amount || 1).toLocaleString('vi-VN')}`}</strong></span>
                            ${firstItem.itemType === 'pet' && firstItem.customSound ? `<span class="pet-sound-chip">"${firstItem.customSound}"</span>` : ''}
                        </div>`}
                </div>
                <div class="mail-card-act">
                    ${m.claimed
                        ? `<span class="mail-claimed-tag">✓ Đã nhận</span>`
                        : (firstItem.itemType === 'blind_bag' && !isMulti
                            ? `<button class="btn-glossy btn-gold btn-sm" onclick="Game.claimMail('${m.id}')">✨ Khui Ngay</button>`
                            : `<button class="btn-glossy btn-green btn-sm" onclick="Game.claimMail('${m.id}')">Nhận Quà${isMulti ? ` (${mailItems.length})` : ''}</button>`)}
                </div>
            </div>`;
        }).join('') + `</div>`;
        return html;
    },

    async claimMail(mailId, silent = false) {
        if (!window.CloudSync || !CloudSync.gardenId) return false;
        const m = (this.mailboxList || []).find(x => x.id === mailId && !x.claimed);
        if (!m) return false;
        if (this._claimingMailIds?.has(mailId)) return false;
        this._claimingMailIds = this._claimingMailIds || new Set();
        this._claimingMailIds.add(mailId);

        try {
            // 1. Mark claimed on Firebase FIRST (prevents any double-claim!)
            await CloudSync.markMailClaimed(CloudSync.gardenId, mailId);
            m.claimed = true;

            const mailItems = (Array.isArray(m.items) && m.items.length > 0)
                ? m.items
                : [{ itemType: m.itemType, itemId: m.itemId, itemName: m.itemName, amount: m.amount, customName: m.customName, customSound: m.customSound }];

            // Single Blind Bag opens unboxing dialog directly
            if (mailItems.length === 1 && mailItems[0].itemType === 'blind_bag') {
                this.openBlindBagUnboxModal();
                return true;
            }

            // 2. Credit ALL items in the bundle into player's account
            let decorChanged = false;
            let latestState = null;
            for (const it of mailItems) {
                if (it.itemType === 'pet') {
                    // Create a brand-new independent pet instance in user.ownedPets (NEVER overwrites existing pets or shop catalog!)
                    PetInventory.addInstance(it.itemId, it.customName || '', it.customSound || '');
                    decorChanged = true;
                } else if (it.itemType === 'decor') {
                    const ld = CloudDecor.load();
                    if (!ld.owned.includes(it.itemId)) ld.owned.push(it.itemId);
                    CloudDecor.save(ld);
                    decorChanged = true;
                } else if (it.itemType !== 'blind_bag') {
                    const res = await API.post('/api/mailbox/claim', {
                        item_type: it.itemType,
                        item_code: it.itemId,
                        quantity: it.amount || 1
                    });
                    if (res?.state) latestState = res.state;
                }
            }
            if (latestState) this.applyState(latestState);
            else if (decorChanged) this.renderGarden();
            await CloudSync.pushNow(this.state);

            if (!silent) {
                SoundFX.playFanfare();
                const summary = mailItems.length > 1
                    ? `${mailItems.length} món quà combo`
                    : `${(mailItems[0].itemType === 'pet' && mailItems[0].customName) ? mailItems[0].customName : (mailItems[0].itemName || mailItems[0].itemId)}${mailItems[0].amount > 1 ? ` x${mailItems[0].amount.toLocaleString('vi-VN')}` : ''}`;
                this.toast(`🎉 Đã nhận quà từ Hộp Thư: ${summary}!`);
            }
            this.onMailboxUpdate(this.mailboxList);
            return true;
        } catch (err) {
            SoundFX.playError();
            this.toast(err.message || 'Không thể nhận thư lúc này!', 'error');
            return false;
        } finally {
            this._claimingMailIds.delete(mailId);
        }
    },

    async claimAllMails() {
        const targets = (this.mailboxList || []).filter(m => !m.claimed && m.itemType !== 'blind_bag');
        if (!targets.length) {
            const bb = (this.mailboxList || []).find(m => !m.claimed && m.itemType === 'blind_bag');
            if (bb) return this.claimMail(bb.id);
            return;
        }
        let count = 0;
        for (const m of targets) {
            const ok = await this.claimMail(m.id, true);
            if (ok) count++;
        }
        if (count > 0) {
            SoundFX.playFanfare();
            this.toast(`🎉 Đã nhận thành công toàn bộ ${count} món quà trong Hộp Thư!`);
            this.onMailboxUpdate(this.mailboxList);
        }
    },

    async clearClaimedMails() {
        if (!window.CloudSync || !CloudSync.gardenId) return;
        const ids = (this.mailboxList || []).filter(m => m.claimed).map(m => m.id);
        if (!ids.length) return;
        await CloudSync.deleteClaimedMails(CloudSync.gardenId, ids);
        SoundFX.playClick();
        this.toast(`🗑️ Đã dọn sạch ${ids.length} thư đã nhận!`, 'info');
    },

    buildShopHTML() {
        const tab = this.activeSubTab || 'pots';
        const lvl = this.state.user.level;
        const cfg = this.state.config;
        let html = `
        <div class="sub-tabs">
            <button class="sub-tab ${tab === 'collection' ? 'active' : ''}" onclick="Game.openModal('shop','collection')">📚 Thư Viện Chậu</button>
            <button class="sub-tab ${tab === 'pots' ? 'active' : ''}" onclick="Game.openModal('shop','pots')"><img src="assets/sprites/pot_royal_gold.png?v=202612301516" alt="" class="ui-inline-icon" /> Chậu Cây</button>
            <button class="sub-tab ${tab === 'seeds' ? 'active' : ''}" onclick="Game.openModal('shop','seeds')">🌱 Danh Mục Hạt Giống</button>
            <button class="sub-tab ${tab === 'pet_food' ? 'active' : ''}" onclick="Game.openModal('shop','pet_food')">🍖 Thức Ăn Thú</button>
            <button class="sub-tab ${tab === 'decor' ? 'active' : ''}" onclick="Game.openModal('shop','decor')">🎀 Trang Trí Mây</button>
            <button class="sub-tab ${tab === 'special' ? 'active' : ''}" onclick="Game.openModal('shop','special')">✨ Vật Phẩm Hỗ Trợ</button>
        </div>`;

        if (tab === 'collection') {
            return html + this.buildPotCollectionHTML();
        }

        if (tab === 'pet_food') {
            html += `
            <div style="background:#fffbeb;border:2px solid #f59e0b;border-radius:14px;padding:10px 14px;margin-bottom:12px;font-size:13px;font-weight:800;color:#78350f;">
                🍖 Cho Linh Thú 12 Con Giáp ăn để duy trì trạng thái <strong>No bụng</strong>, kích hoạt <strong>🛡️ 80% Chống Trộm Hoa</strong> và nhận thêm buff Vàng/EXP cho tầng mây!
            </div>
            <div class="cards-grid">` + PET_FOOD_CATALOG.map(f => {
                const ownedQty = this.getInvQty('pet_food', f.code);
                const isDia = f.price_diamonds > 0;
                const priceStr = isDia
                    ? `💎 ${f.price_diamonds}`
                    : `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${f.price_gold.toLocaleString('vi-VN')}`;
                return `
                <div class="item-card ${isDia ? 'pot-diamond-vip' : ''}">
                    <div class="item-card-top">
                        <img src="${f.img}" alt="${f.name}" loading="lazy" decoding="async" style="width:62px;height:62px;object-fit:contain;" />
                        <div>
                            <div class="item-card-title">${f.name}</div>
                            <div class="item-card-sub">${f.desc}</div>
                        </div>
                    </div>
                    <div class="item-tags">
                        <span class="tag tag-green">⏱ No ${f.durationHours} giờ</span>
                        ${f.goldBonus ? `<span class="tag tag-amber">+${f.goldBonus}% Vàng tầng</span>` : ''}
                        ${f.expBonus ? `<span class="tag tag-purple">+${f.expBonus}% EXP tầng</span>` : ''}
                        <span class="tag tag-blue">🎒 Đang có: x${ownedQty}</span>
                    </div>
                    <div class="seed-buy-row">
                        <button class="btn-glossy btn-green btn-sm" onclick="Game.buyShopItem('pet_food','${f.code}',1)">Mua 1 (${priceStr})</button>
                        <button class="btn-glossy btn-gold btn-sm" onclick="Game.openBulkPetFoodModal('${f.code}')">Mua Nhiều</button>
                    </div>
                </div>`;
            }).join('') + `</div>`;
            return html;
        }

        if (tab === 'decor') {
            const data = CloudDecor.load();
            const ownedPets = PetInventory.load();
            const floors = this.state.user.floors_unlocked || 2;
            const targetFl = Math.min(floors - 1, this.decorTargetFloor || 0);
            const equippedDecor = (data.floors[String(targetFl)] || []).filter(c => !String(c).startsWith('pet_'));
            const petsEventSale = Boolean(this.state.config?.pets_event_sale);

            const renderDecorCard = (d) => {
                const owned = data.owned.includes(d.code);
                const isOn = equippedDecor.includes(d.code);
                const actionHtml = owned
                    ? `<button class="btn-glossy ${isOn ? 'btn-red' : 'btn-green'} btn-sm" onclick="CloudDecor.toggleFloor(${targetFl}, '${d.code}')">${isOn ? `Tháo khỏi Tầng ${targetFl + 1}` : `🎀 Gắn lên Tầng ${targetFl + 1}`}</button>`
                    : `<button class="btn-glossy btn-amber btn-sm" onclick="CloudDecor.buy('${d.code}')">Mua Trang Trí (<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${d.price})</button>`;
                return `
                <div class="item-card">
                    <div class="item-card-top">
                        <img src="${d.img}" alt="${d.name}" loading="lazy" decoding="async" style="width:58px;height:58px;object-fit:contain;" />
                        <div>
                            <div class="item-card-title">${d.name}</div>
                            <div class="item-card-sub">${d.desc}</div>
                        </div>
                    </div>
                    <div class="item-tags">
                        <span class="tag tag-purple">✨ ${d.buff}</span>
                        <span class="tag tag-blue">${d.slot.startsWith('hang') ? 'Treo đáy mây' : (d.slot === 'edge' ? 'Mép đám mây' : 'Bay quanh mây')}</span>
                    </div>
                    ${actionHtml}
                </div>`;
            };

            // Section 2: Player's Owned Pet Instances (Each instance has unique instanceId, customName, customSound & floorIndex!)
            const renderOwnedPetCard = (inst) => {
                const sp = PetInventory.findSpecies(inst.speciesId);
                if (!sp) return '';
                const isOnTarget = inst.floorIndex !== null && inst.floorIndex !== undefined && Number(inst.floorIndex) === targetFl;
                const isOnOther = inst.floorIndex !== null && inst.floorIndex !== undefined && Number(inst.floorIndex) !== targetFl;
                const safeName = String(inst.customName || sp.name).replace(/&/g, '&amp;').replace(/</g, '&lt;');
                const safeSound = String(inst.customSound || sp.soundText).replace(/&/g, '&amp;').replace(/</g, '&lt;');
                const statusBadge = isOnTarget
                    ? `<span class="tag tag-green">☁️ Đang ở Tầng ${targetFl + 1}</span>`
                    : (isOnOther
                        ? `<span class="tag tag-amber">☁️ Đang ở Tầng ${Number(inst.floorIndex) + 1}</span>`
                        : `<span class="tag tag-blue">🎒 Trong kho</span>`);
                const isFed = PetInventory.isFed(inst);
                const remStr = isFed ? `🟢 Còn no ${PetInventory.fmtCountdown(PetInventory.getRemainingMs(inst))}` : `🍖 Đang đói (🛡️ 0%)`;
                return `
                <div class="item-card pet-shop-card">
                    <div class="item-card-top">
                        <img src="${sp.img}" alt="${safeName}" loading="lazy" decoding="async" style="width:58px;height:58px;object-fit:contain;" />
                        <div>
                            <div class="item-card-title">${safeName} <span class="pet-sound-chip">"${safeSound}"</span></div>
                            <div class="item-card-sub">Loài gốc: <strong>${sp.name}</strong> • ${isFed ? '🛡️ Đang bật 80% chống trộm' : '⚠️ Cần cho ăn để bật giữ nhà!'}</div>
                        </div>
                    </div>
                    <div class="item-tags">
                        ${statusBadge}
                        <span class="tag ${isFed ? 'tag-green' : 'tag-amber'}">${remStr}</span>
                    </div>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        <button class="btn-glossy ${isOnTarget ? 'btn-red' : 'btn-green'} btn-sm" style="flex:1;" onclick="PetInventory.toggleFloor('${inst.instanceId}', ${targetFl})">
                            ${isOnTarget ? `Cất khỏi Tầng ${targetFl + 1}` : (isOnOther ? `🐾 Chuyển sang Tầng ${targetFl + 1}` : `🐾 Cho lên Tầng ${targetFl + 1}`)}
                        </button>
                        <button class="btn-glossy btn-gold btn-sm" onclick="Game.openPetFeedModal('${inst.instanceId}')">🍖 Cho Ăn</button>
                    </div>
                </div>`;
            };

            // Section 3: Immutable Shop Catalog (12 Zodiac Species — NEVER modified by player's owned pets!)
            const renderCatalogPetCard = (sp) => {
                const ownedCount = ownedPets.filter(p => p.speciesId === sp.speciesId).length;
                const isLockedLimited = !petsEventSale;
                const actionHtml = isLockedLimited
                    ? `<div class="pet-limited-note">🔒 Vật phẩm Limited độc quyền — Chỉ nhận được qua quà tặng từ Admin hoặc sự kiện đặc biệt</div>`
                    : `<button class="btn-glossy btn-amber btn-sm" onclick="PetInventory.buyFromEventShop('${sp.speciesId}')">🐾 Nhận Nuôi Sự Kiện (<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${sp.price})</button>`;
                return `
                <div class="item-card pet-shop-card ${isLockedLimited && ownedCount === 0 ? 'pet-locked-limited' : ''}">
                    <div class="item-card-top">
                        <img src="${sp.img}" alt="${sp.name}" loading="lazy" decoding="async" style="width:58px;height:58px;object-fit:contain;" />
                        <div>
                            <div class="item-card-title">${sp.name} <span class="pet-sound-chip">"${sp.soundText}"</span></div>
                            <div class="item-card-sub">${sp.desc}</div>
                        </div>
                    </div>
                    <div class="item-tags">
                        <span class="tag tag-limited-vip">👑 LIMITED (Sự Kiện / Admin)</span>
                        <span class="tag tag-guard-pet">${sp.buff}</span>
                        ${ownedCount > 0 ? `<span class="tag tag-green">🎒 Đang sở hữu: x${ownedCount}</span>` : ''}
                    </div>
                    ${actionHtml}
                </div>`;
            };

            html += `
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;background:#fef3c7;padding:8px 12px;border-radius:14px;border:2px solid #f59e0b;">
                <strong style="font-size:13px;color:#78350f;">☁️ Chọn tầng mây để gắn trang trí & thú cưng:</strong>
                ${Array.from({ length: floors }, (_, i) => `
                    <button class="sub-tab ${targetFl === i ? 'active' : ''}" style="font-size:12px;padding:3px 10px;" onclick="Game.decorTargetFloor=${i}; Game.renderModalContent()">Tầng ${i + 1}</button>
                `).join('')}
            </div>
            <div class="decor-section-title">🎀 Trang Trí Tầng Mây (${DECOR_CATALOG.length})</div>
            <div class="cards-grid">${DECOR_CATALOG.map(renderDecorCard).join('')}</div>

            <div class="decor-section-title" style="margin-top:18px;">🐾 Kho Thú Cưng Của Bạn (${ownedPets.length} bé)</div>
            ${ownedPets.length > 0 ? `
                <div class="feed-all-bar">
                    <div style="font-size:12.5px;font-weight:800;color:#78350f;">
                        🍖 <strong>Cho Ăn Tất Cả Linh Thú Trên Tầng:</strong>
                    </div>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                        ${PET_FOOD_CATALOG.map(f => {
                            const qty = this.getInvQty('pet_food', f.code);
                            return `<button class="btn-glossy ${qty > 0 ? 'btn-green' : 'btn-cloud'} btn-xs" onclick="PetInventory.feedAllPets('${f.code}')">
                                <img src="${f.img}" alt="" style="width:18px;height:18px;object-fit:contain;vertical-align:middle;" /> ${f.name.split(' ')[0]} (x${qty})
                            </button>`;
                        }).join('')}
                        <button class="btn-glossy btn-gold btn-xs" onclick="Game.openModal('shop','pet_food')">🛒 Mua Thức Ăn</button>
                    </div>
                </div>
                <div class="cards-grid">${ownedPets.map(renderOwnedPetCard).join('')}</div>`
                : `<div class="item-card" style="text-align:center;color:#7c5233;font-weight:800;padding:16px;">🎒 Kho thú cưng của bạn hiện đang trống. Hãy nhận thú cưng từ Hộp Thư quà tặng Admin hoặc Sự Kiện Đặc Biệt!</div>`}

            <div class="decor-section-title" style="margin-top:18px;">👑 Danh Mục 12 Con Giáp — LIMITED Độc Quyền (Catalog Gốc)</div>
            <div class="cards-grid">${PET_CATALOG.map(renderCatalogPetCard).join('')}</div>`;
            return html;
        }

        if (tab === 'pots') {
            const allPots = this.state.catalog.pots || [];
            const f = this.potFilter || 'all';
            const filtered = allPots.filter(p => {
                if (f === 'all') return true;
                if (f === 'star') return p.tier === 'star' || p.code.startsWith('star_');
                if (f === 'zodiac') return p.tier === 'zodiac' || p.code.startsWith('zodiac_');
                if (f === 'festival') return p.tier === 'festival' || p.code.startsWith('fest_');
                if (f === 'vip') return p.tier === 'vip' || p.tier === 'legendary' || p.code.startsWith('vip_');
                return !['star', 'zodiac', 'festival', 'vip', 'legendary'].includes(p.tier) && !p.code.startsWith('star_') && !p.code.startsWith('zodiac_') && !p.code.startsWith('fest_') && !p.code.startsWith('vip_');
            }).sort((a, b) => {
                // Gold pots first (sorted by % Speed ASC), Diamond VIP pots at the end (sorted by % Speed ASC)
                const aDia = (Number(a.price_diamonds) > 0) ? 1 : 0;
                const bDia = (Number(b.price_diamonds) > 0) ? 1 : 0;
                if (aDia !== bDia) return aDia - bDia;
                const spdDiff = Number(a.speed_bonus || 0) - Number(b.speed_bonus || 0);
                if (spdDiff !== 0) return spdDiff;
                const goldDiff = Number(a.price_gold || 0) - Number(b.price_gold || 0);
                if (goldDiff !== 0) return goldDiff;
                return Number(a.price_diamonds || 0) - Number(b.price_diamonds || 0);
            });
            html += `
            <div class="sub-tabs" style="margin-bottom:10px;">
                <button class="sub-tab ${f === 'all' ? 'active' : ''}" style="font-size:12.5px;padding:4px 11px;" onclick="Game.setPotFilter('all')">Tất cả (${allPots.length})</button>
                <button class="sub-tab ${f === 'star' ? 'active' : ''}" style="font-size:12.5px;padding:4px 11px;" onclick="Game.setPotFilter('star')">🌟 Bộ Chậu Sao (6)</button>
                <button class="sub-tab ${f === 'zodiac' ? 'active' : ''}" style="font-size:12.5px;padding:4px 11px;" onclick="Game.setPotFilter('zodiac')">♈ 12 Hoàng Đạo</button>
                <button class="sub-tab ${f === 'classic' ? 'active' : ''}" style="font-size:12.5px;padding:4px 11px;" onclick="Game.setPotFilter('classic')">💎 Cơ Bản & Đá Quý</button>
                <button class="sub-tab ${f === 'festival' ? 'active' : ''}" style="font-size:12.5px;padding:4px 11px;" onclick="Game.setPotFilter('festival')">🎄 Lễ Hội / Mùa</button>
                <button class="sub-tab ${f === 'vip' ? 'active' : ''}" style="font-size:12.5px;padding:4px 11px;" onclick="Game.setPotFilter('vip')">👑 VIP / Thần Thoại</button>
            </div>`;
            html += `<div class="cards-grid">` + filtered.map(pot => {
                const locked = lvl < pot.unlock_level;
                const isDiamondPot = Number(pot.price_diamonds) > 0;
                const priceStr = isDiamondPot ? `💎 ${pot.price_diamonds}` : `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${Number(pot.price_gold || 0).toLocaleString('vi-VN')}`;
                const elem = Sprites.getPotElement(pot);
                return `
                <div class="item-card ${isDiamondPot ? 'pot-diamond-vip' : ''}">
                    <div class="item-card-top">
                        ${Sprites.pot(pot, 0, 58)}
                        <div>
                            <div class="item-card-title">${pot.name}</div>
                            <div class="item-card-sub">${pot.description}</div>
                        </div>
                    </div>
                    <div class="item-tags">
                        ${isDiamondPot ? `<span class="tag tag-diamond-vip">💎 Kim Cương VIP</span>` : ''}
                        ${elem.label ? `<span class="tag tag-purple">${elem.label}</span>` : ''}
                        <span class="tag tag-green">⚡ +${pot.speed_bonus}% Tốc độ</span>
                        <span class="tag tag-blue">⭐ +${pot.exp_bonus}% EXP</span>
                        <span class="tag tag-amber"><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />+${pot.gold_bonus}% Vàng</span>
                        <span class="tag tag-purple">🦋 +${pot.bug_bonus}% Bọ</span>
                    </div>
                    <button class="btn-glossy ${locked ? 'btn-gray' : (isDiamondPot ? 'btn-purple' : 'btn-amber')} btn-sm" ${locked ? 'disabled' : ''} onclick="Game.buyShopItem('pot','${pot.code}',1)">
                        ${locked ? `🔒 Mở ở Cấp ${pot.unlock_level}` : `Mua (${priceStr})`}
                    </button>
                </div>`;
            }).join('') + `</div>`;
        } else if (tab === 'special') {
            const specials = [
                { code: 'fertilizer', name: 'Phân Bón Thần Kỳ', desc: `Giảm ngay ${cfg.fertilizer_speedup_percent}% thời gian lớn của cây.`, price: `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${cfg.fertilizer_price_gold}` },
                { code: 'upgrade_stone', name: 'Đá Nâng Cấp Chậu', desc: 'Nguyên liệu cường hóa chậu cây lên +1 đến +5.', price: `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${cfg.upgrade_stone_price_gold}` },
                { code: 'lucky_charm', name: 'Cỏ 4 Lá May Mắn', desc: 'Tăng thêm +20% tỉ lệ thành công khi cường hóa chậu.', price: `💎 ${cfg.lucky_charm_price_diamonds}` },
            ];
            html += `<div class="cards-grid">` + specials.map(sp => `
                <div class="item-card">
                    <div class="item-card-top">
                        ${Sprites.itemIcon('special', sp.code, this.state.catalog, 48)}
                        <div>
                            <div class="item-card-title">${sp.name}</div>
                            <div class="item-card-sub">Đang có: <strong>x${this.getInvQty('special', sp.code)}</strong></div>
                        </div>
                    </div>
                    <p style="font-size:12px;color:#64748b;font-weight:700;">${sp.desc}</p>
                    <button class="btn-glossy btn-green btn-sm" onclick="Game.buyShopItem('special','${sp.code}',1)">Mua x1 (${sp.price})</button>
                </div>
            `).join('') + `</div>`;
        } else {
            const allPlants = this.state.catalog.plants || [];
            const sf = this.seedFilter || 'all';
            const filtered = allPlants.filter(p => {
                if (sf === 'all') return true;
                if (sf === 'legendary') return p.category === 'legendary';
                if (sf === 'fruit') return p.category === 'fruit' || p.category === 'crop';
                return p.category === 'flower';
            });
            html += `
            <div class="sub-tabs" style="margin-bottom:10px;">
                <button class="sub-tab ${sf === 'all' ? 'active' : ''}" style="font-size:12.5px;padding:4px 11px;" onclick="Game.setSeedFilter('all')">Tất cả (${allPlants.length})</button>
                <button class="sub-tab ${sf === 'legendary' ? 'active' : ''}" style="font-size:12.5px;padding:4px 11px;" onclick="Game.setSeedFilter('legendary')">✨ Cây Phép Thuật</button>
                <button class="sub-tab ${sf === 'flower' ? 'active' : ''}" style="font-size:12.5px;padding:4px 11px;" onclick="Game.setSeedFilter('flower')">🌸 Hoa Cổ Điển</button>
                <button class="sub-tab ${sf === 'fruit' ? 'active' : ''}" style="font-size:12.5px;padding:4px 11px;" onclick="Game.setSeedFilter('fruit')">🍎 Trái Cây & Đặc Biệt</button>
            </div>`;
            html += `<div class="cards-grid">` + filtered.map(p => {
                const locked = lvl < p.unlock_level;
                const ownedSeeds = this.getInvQty('seed', p.code);
                return `
                <div class="item-card">
                    <div class="item-card-top">
                        ${Sprites.plant(p, 3, 60)}
                        <div>
                            <div class="item-card-title">${p.name}</div>
                            <div class="item-card-sub">${p.description}</div>
                        </div>
                    </div>
                    <div class="item-tags">
                        ${p.category === 'legendary' ? '<span class="tag tag-purple">✨ Phép Thuật</span>' : ''}
                        ${ownedSeeds > 0 ? `<span class="tag tag-green">🎒 Kho: x${ownedSeeds}</span>` : ''}
                        <span class="tag tag-amber">Hạt: <img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${p.seed_price}</span>
                        <span class="tag tag-green">Bán: <img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${p.sell_price} x${p.harvest_yield}</span>
                        <span class="tag tag-blue">⏱ ${p.grow_time}s</span>
                        <span class="tag tag-purple">+${p.exp_reward} EXP</span>
                    </div>
                    ${locked
                        ? `<button class="btn-glossy btn-gray btn-sm" disabled>🔒 Cấp ${p.unlock_level}</button>`
                        : `<div class="seed-buy-row">
                            <button class="btn-glossy btn-green btn-sm" onclick="Game.buySeed('${p.code}', 1)">Mua 1</button>
                            <button class="btn-glossy btn-gold btn-sm" onclick="Game.openBulkSeedModal('${p.code}')">Mua Nhiều</button>
                           </div>`}
                </div>`;
            }).join('') + `</div>`;
        }
        return html;
    },

    getOwnedPotTotal(code) {
        if (!this.state) return 0;
        const inInv = this.getInvQty('pot', code);
        const onFloors = (this.state.garden_slots || []).filter(s => s.pot_code === code).length;
        return inInv + onFloors;
    },

    buildPotCollectionHTML() {
        const shelves = [
            {
                title: '💎 Bộ Chậu Đá Quý (5 Chậu)',
                subtitle: 'Ghép từ: 1 Chậu Cơ Bản + 500<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />+ 1 Đá Sao • Giảm 11%–14% thời gian, +8%–10% Vàng',
                codes: ['quartz', 'agate', 'granite', 'jade_emerald', 'diamond_pot'],
                tierType: 'gem',
                cols: 5,
            },
            {
                title: '🌟 Bộ Chậu Sao (6 Chậu)',
                subtitle: 'Ghép từ: 1 Chậu Cơ Bản / Đá Quý + Vàng + 2 Đá Sao • Giảm 15%–22% thời gian, +10% Vàng',
                codes: ['star_shooting', 'star_evening', 'star_morning', 'star_venus', 'star_comet', 'star_bright'],
                tierType: 'star',
                cols: 6,
            },
            {
                title: '♈ Bộ Hoàng Đạo 1 (6 Cung Đầu)',
                subtitle: 'Tiến hóa từ: 1 Chậu Sao + 1.800<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />+ 3 Đá Sao • Giảm 25%–30% thời gian, +20% Vàng & EXP, +30% chống trộm',
                codes: ['zodiac_aries', 'zodiac_taurus', 'zodiac_gemini', 'zodiac_cancer', 'zodiac_leo', 'zodiac_virgo'],
                tierType: 'zodiac',
                cols: 6,
            },
            {
                title: '♎ Bộ Hoàng Đạo 2 (6 Cung Sau)',
                subtitle: 'Tiến hóa từ: 1 Chậu Sao + 1.800<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />+ 3 Đá Sao • Giảm 31%–35% thời gian, +20% Vàng & EXP, +30% chống trộm',
                codes: ['zodiac_libra', 'zodiac_scorpio', 'zodiac_sagittarius', 'zodiac_capricorn', 'zodiac_aquarius', 'zodiac_pisces'],
                tierType: 'zodiac',
                cols: 6,
            },
            {
                title: '👑 Bộ Thần Thoại & Sự Kiện VIP (6 Chậu Siêu Cấp)',
                subtitle: 'Tiến hóa từ: 1 Chậu Hoàng Đạo + 3.500<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />+ 5 Đá Sao • Giảm 35%–45% thời gian, +30% Vàng & EXP, +50% chống trộm!',
                codes: ['myth_zeus', 'myth_poseidon', 'myth_hades', 'myth_athena', 'myth_apollo', 'event_dragon_tet'],
                tierType: 'myth',
                cols: 6,
            },
        ];

        const stones = this.getInvQty('special', 'upgrade_stone');
        const allCodes = shelves.flatMap(s => s.codes);
        const ownedTypes = allCodes.filter(c => this.getOwnedPotTotal(c) > 0).length;

        let out = `
        <div class="pot-collection-banner">
            <div>
                <strong>📚 Thư Viện Sưu Tầm Chậu Quý Hiếm: ${ownedTypes} / ${allCodes.length} mẫu (5 Kệ)</strong>
                <div style="font-size:12px;color:#fef3c7;margin-top:2px;">Đá Sao hiện có: <strong>✨ x${stones}</strong> • Vàng: <strong><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${(this.state.user.gold || 0).toLocaleString()}</strong></div>
            </div>
            <button class="btn-glossy btn-amber btn-xs" onclick="Game.openModal('shop','special')">✨ Mua Đá Sao</button>
        </div>`;

        for (const shelf of shelves) {
            const shelfOwned = shelf.codes.filter(c => this.getOwnedPotTotal(c) > 0).length;
            const totalInShelf = shelf.codes.length;
            out += `
            <div class="pot-shelf-box ${shelf.tierType === 'myth' ? 'pot-shelf-vip' : ''}">
                <div class="pot-shelf-header">
                    <span class="pot-shelf-title">${shelf.title} (${shelfOwned}/${totalInShelf})</span>
                    <span class="pot-shelf-sub">${shelf.subtitle}</span>
                </div>
                <div class="pot-shelf-grid ${shelf.cols === 5 ? 'cols-5' : ''}">
                    ${shelf.codes.map(code => {
                        const pot = this.getPot(code);
                        if (!pot) return '';
                        const qty = this.getOwnedPotTotal(code);
                        const owned = qty > 0;
                        const goldCost = shelf.tierType === 'gem' ? 500
                            : (shelf.tierType === 'star' ? Math.round((pot.price_gold || 1500) * 0.5)
                            : (shelf.tierType === 'zodiac' ? 1800 : 3500));
                        const stoneCost = shelf.tierType === 'gem' ? 1 : (shelf.tierType === 'star' ? 2 : (shelf.tierType === 'zodiac' ? 3 : 5));
                        const guardTxt = shelf.tierType === 'myth' ? ' • 🛡️50%' : (shelf.tierType === 'zodiac' ? ' • 🛡️30%' : '');
                        const matLabel = shelf.tierType === 'gem' ? '1 Chậu Cơ Bản' : (shelf.tierType === 'star' ? '1 Chậu Cơ Bản/Đá Quý' : (shelf.tierType === 'zodiac' ? '1 Chậu Sao' : '1 Chậu Hoàng Đạo'));
                        const hint = `Cần ${matLabel} + ${goldCost.toLocaleString()} Vàng + ${stoneCost} Đá Sao`;
                        return `
                        <div class="pot-shelf-slot ${owned ? 'owned' : 'locked'}" title="${pot.name} — ${hint}">
                            ${owned ? `<span class="shelf-qty-badge">x${qty}</span>` : `<span class="shelf-lock-badge">🔒</span>`}
                            <div class="shelf-pot-art">${Sprites.pot(pot, 0, 66)}</div>
                            <div class="shelf-pot-name">${pot.name.replace('Chậu ', '')}</div>
                            <div class="shelf-pot-stats">⚡-${pot.speed_bonus}% • <img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />+${pot.gold_bonus}%${guardTxt}</div>
                            <button class="btn-glossy ${owned ? 'btn-blue' : (shelf.tierType === 'myth' ? 'btn-gold' : 'btn-green')} btn-xs shelf-craft-btn" onclick="Game.craftRarePot('${code}')">
                                ✨ Ghép (${goldCost}<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />)
                            </button>
                        </div>`;
                    }).join('')}
                </div>
                <div class="pot-shelf-plank"></div>
            </div>`;
        }
        return out;
    },

    async craftRarePot(targetCode) {
        try {
            const res = await API.post('/api/pots/craft', { target_code: targetCode });
            SoundFX.playFanfare();
            this.applyState(res.state);
            this.renderModalContent();
            this.toast(res.message);
        } catch (err) {
            SoundFX.playError();
            this.toast(err.message, 'error');
        }
    },

    setPotFilter(f) {
        SoundFX.playClick();
        this.potFilter = f;
        this.renderModalContent();
    },

    setSeedFilter(f) {
        SoundFX.playClick();
        this.seedFilter = f;
        this.renderModalContent();
    },

    async buyShopItem(itemType, itemCode, qty) {
        try {
            const res = await API.post('/api/shop/buy', { item_type: itemType, item_code: itemCode, quantity: qty });
            SoundFX.playCoin();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async buySeed(plantCode, qty = 1) {
        const q = Math.max(1, Math.min(9999, Math.floor(Number(qty || 1))));
        try {
            const res = await API.post('/api/shop/buy', { item_type: 'seed', item_code: plantCode, quantity: q });
            SoundFX.playCoin();
            this.selectedSeed = plantCode;
            this.applyState(res.state);
            this.toast(res.message);
            return true;
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
            return false;
        }
    },

    openBulkPetFoodModal(foodCode) {
        const food = PetInventory.findFood(foodCode);
        if (!food || !this.state) return;
        SoundFX.playClick();
        this._bulkFoodCode = foodCode;
        const owned = this.getInvQty('pet_food', foodCode);
        const isDia = food.price_diamonds > 0;
        const unitPrice = isDia ? food.price_diamonds : food.price_gold;
        const unitLabel = isDia ? `💎 ${unitPrice}` : `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${unitPrice.toLocaleString('vi-VN')}`;
        const curBal = isDia ? `💎 ${(this.state.user.diamonds || 0).toLocaleString('vi-VN')}` : `${(this.state.user.gold || 0).toLocaleString('vi-VN')} Vàng`;
        const body = document.getElementById('bulk-seed-body');
        body.innerHTML = `
            <div class="bulk-seed-head">
                <img src="${food.img}" alt="${food.name}" style="width:62px;height:62px;object-fit:contain;" />
                <div style="flex:1;min-width:0;">
                    <div class="item-card-title" style="font-size:16px;">${food.name}</div>
                    <div class="item-card-sub" style="margin-top:3px;">Đơn giá: <strong>${unitLabel}</strong> / phần • No ${food.durationHours}h</div>
                    <div style="font-size:12px;font-weight:800;color:#15803d;margin-top:2px;">
                        🎒 Đang có: <strong>x${owned}</strong> • Hiện có: <strong>${curBal}</strong>
                    </div>
                </div>
            </div>
            <div class="bulk-seed-stepper">
                <button type="button" class="btn-glossy btn-cloud bulk-step-btn" onclick="Game.adjustBulkPetFoodQty(-1)">−</button>
                <input type="number" id="bulk-food-qty" class="bulk-qty-input" min="1" max="999" value="5" oninput="Game.updateBulkPetFoodSummary()" />
                <button type="button" class="btn-glossy btn-cloud bulk-step-btn" onclick="Game.adjustBulkPetFoodQty(1)">+</button>
            </div>
            <div class="bulk-seed-quick">
                <button type="button" class="btn-glossy btn-cloud btn-sm" onclick="Game.adjustBulkPetFoodQty(10)">+10</button>
                <button type="button" class="btn-glossy btn-cloud btn-sm" onclick="Game.adjustBulkPetFoodQty(50)">+50</button>
                <button type="button" class="btn-glossy btn-gold btn-sm" onclick="Game.setBulkPetFoodMax()">Tối đa (Max)</button>
            </div>
            <div id="bulk-food-total" class="bulk-seed-total"></div>
            <div class="bulk-seed-actions">
                <button type="button" class="btn-glossy btn-cloud btn-sm" onclick="Game.closeBulkSeedModal()">Hủy</button>
                <button type="button" id="btn-confirm-bulk-food" class="btn-glossy btn-green btn-sm" onclick="Game.confirmBulkPetFoodBuy()">✅ Xác Nhận Mua</button>
            </div>`;
        document.getElementById('bulk-seed-backdrop').classList.remove('hidden');
        this.updateBulkPetFoodSummary();
    },

    adjustBulkPetFoodQty(delta) {
        const inp = document.getElementById('bulk-food-qty');
        if (!inp) return;
        SoundFX.playClick();
        const cur = Math.max(1, parseInt(inp.value, 10) || 1);
        inp.value = Math.max(1, Math.min(999, cur + delta));
        this.updateBulkPetFoodSummary();
    },

    setBulkPetFoodMax() {
        const food = PetInventory.findFood(this._bulkFoodCode);
        const inp = document.getElementById('bulk-food-qty');
        if (!food || !inp || !this.state) return;
        SoundFX.playClick();
        const isDia = food.price_diamonds > 0;
        const unit = Math.max(1, isDia ? food.price_diamonds : food.price_gold);
        const bal = isDia ? (this.state.user.diamonds || 0) : (this.state.user.gold || 0);
        inp.value = Math.max(1, Math.min(999, Math.floor(bal / unit)));
        this.updateBulkPetFoodSummary();
    },

    updateBulkPetFoodSummary() {
        const food = PetInventory.findFood(this._bulkFoodCode);
        const inp = document.getElementById('bulk-food-qty');
        const totalEl = document.getElementById('bulk-food-total');
        const confirmBtn = document.getElementById('btn-confirm-bulk-food');
        if (!food || !inp || !totalEl || !confirmBtn || !this.state) return;
        const qty = Math.max(1, Math.min(999, parseInt(inp.value, 10) || 0));
        const isDia = food.price_diamonds > 0;
        const total = qty * (isDia ? food.price_diamonds : food.price_gold);
        const bal = isDia ? (this.state.user.diamonds || 0) : (this.state.user.gold || 0);
        const enough = qty >= 1 && bal >= total;
        const curIcon = isDia ? '💎 ' : '<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />';
        totalEl.className = `bulk-seed-total ${enough ? '' : 'insufficient'}`;
        totalEl.innerHTML = `Tổng thanh toán: <strong>${curIcon}${total.toLocaleString('vi-VN')}</strong>${enough ? '' : ' — Không đủ!'}`;
        confirmBtn.disabled = !enough;
    },

    async confirmBulkPetFoodBuy() {
        const food = PetInventory.findFood(this._bulkFoodCode);
        const inp = document.getElementById('bulk-food-qty');
        if (!food || !inp) return;
        const qty = Math.max(1, Math.min(999, parseInt(inp.value, 10) || 1));
        this.closeBulkSeedModal();
        await this.buyShopItem('pet_food', food.code, qty);
    },

    openPetFeedModal(instanceId) {
        const petInfo = PetInventory.getByInstanceId(instanceId);
        if (!petInfo || !petInfo.species) return;
        this.activeModal = 'pet_feed';
        this._activeFeedPetId = instanceId;
        const isFed = PetInventory.isFed(petInfo);
        const remMs = PetInventory.getRemainingMs(petInfo);
        const pct = isFed ? Math.min(100, Math.max(6, Math.round((remMs / (24 * 3600 * 1000)) * 100))) : 0;
        const activeFood = isFed && petInfo.foodTier ? PetInventory.findFood(petInfo.foodTier) : null;
        const floorText = (petInfo.floorIndex !== null && petInfo.floorIndex !== undefined)
            ? `☁️ Đang canh gác Tầng Mây ${Number(petInfo.floorIndex) + 1}`
            : '🎒 Đang nghỉ trong Kho Thú Cưng';

        document.getElementById('modal-title').innerHTML = `🐾 Linh Thú: ${petInfo.displayName}`;
        document.getElementById('modal-body').innerHTML = `
            <div class="item-card" style="margin-bottom:12px;">
                <div class="item-card-top">
                    <img src="${petInfo.species.img}" alt="${petInfo.displayName}" style="width:68px;height:68px;object-fit:contain;" />
                    <div style="flex:1;">
                        <div class="item-card-title" style="font-size:17px;">${petInfo.displayName} <span class="pet-sound-chip">"${petInfo.displaySound}"</span></div>
                        <div class="item-card-sub">Loài: <strong>${petInfo.species.name}</strong> • ${floorText}</div>
                        <div style="margin-top:5px;font-size:13.5px;font-weight:900;color:${isFed ? '#15803d' : '#dc2626'};">
                            <span id="pet-feed-countdown">${isFed ? `Còn no: ${PetInventory.fmtCountdown(remMs)}` : 'Đang đói lả!'}</span>
                        </div>
                    </div>
                </div>
                <div class="pet-feed-status-bar"><div class="pet-feed-status-fill" style="width:${pct}%"></div></div>
                <div class="item-tags">
                    <span class="tag ${isFed ? 'tag-green' : 'tag-amber'}">${isFed ? '🛡️ Đang bật 80% Chống Trộm Hoa' : '⚠️ Đang đói: 0% Chống Trộm (hãy cho ăn!)'}</span>
                    ${activeFood && (activeFood.goldBonus || activeFood.expBonus)
                        ? `<span class="tag tag-purple">✨ Buff ${activeFood.name}: +${activeFood.goldBonus}% Vàng${activeFood.expBonus ? ` & +${activeFood.expBonus}% EXP` : ''}</span>`
                        : ''}
                </div>
            </div>
            <div class="decor-section-title">🍖 Chọn Thức Ăn — Cho Ăn Ngay</div>
            <div class="cards-grid">
                ${PET_FOOD_CATALOG.map(f => {
                    const qty = this.getInvQty('pet_food', f.code);
                    return `
                    <div class="item-card">
                        <div class="item-card-top">
                            <img src="${f.img}" alt="${f.name}" style="width:52px;height:52px;object-fit:contain;" />
                            <div>
                                <div class="item-card-title">${f.name}</div>
                                <div class="item-card-sub">${f.buff}</div>
                            </div>
                        </div>
                        <div class="item-tags">
                            <span class="tag tag-blue">🎒 Trong kho: <strong>x${qty}</strong></span>
                        </div>
                        ${qty > 0
                            ? `<button class="btn-glossy btn-green btn-sm" onclick="PetInventory.feedPet('${petInfo.instanceId}','${f.code}')">🍖 Cho Ăn Ngay (+${f.durationHours}h)</button>`
                            : `<button class="btn-glossy btn-gold btn-sm" onclick="Game.openModal('shop','pet_food')">🛒 Mua ${f.name}</button>`}
                    </div>`;
                }).join('')}
            </div>`;
        document.getElementById('modal-backdrop').classList.remove('hidden');
        this.updatePausedClass();
    },

    spawnPetHearts(floorIdx) {
        const actor = document.getElementById(`cloud-pet-${floorIdx}`);
        const layer = document.getElementById('fx-layer');
        if (!actor || !layer) return;
        const rect = actor.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        [-16, 0, 16].forEach((hx, i) => {
            const el = document.createElement('div');
            el.className = 'pet-heart-fx';
            el.textContent = i === 1 ? '💖' : '❤️';
            el.style.left = `${rect.left + rect.width * 0.5}px`;
            el.style.top = `${rect.top + 4}px`;
            el.style.setProperty('--hx', `${hx}px`);
            el.style.animationDelay = `${i * 0.1}s`;
            layer.appendChild(el);
            const rm = () => { if (el.parentNode) el.remove(); };
            el.addEventListener('animationend', rm, { once: true });
            setTimeout(rm, 1300);
        });
    },

    openBulkSeedModal(plantCode) {
        const plant = this.getPlant(plantCode);
        if (!plant || !this.state) return;
        SoundFX.playClick();
        this._bulkSeedCode = plantCode;
        const owned = this.getInvQty('seed', plantCode);
        const body = document.getElementById('bulk-seed-body');
        body.innerHTML = `
            <div class="bulk-seed-head">
                ${Sprites.plant(plant, 3, 62)}
                <div style="flex:1;min-width:0;">
                    <div class="item-card-title" style="font-size:16px;">${plant.name}</div>
                    <div class="item-card-sub" style="margin-top:3px;">
                        Đơn giá: <strong><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${plant.seed_price.toLocaleString('vi-VN')}</strong> / hạt
                    </div>
                    <div style="font-size:12px;font-weight:800;color:#15803d;margin-top:2px;">
                        🎒 Đang có trong kho: <strong>x${owned}</strong> • Vàng hiện có: <strong>${(this.state.user.gold || 0).toLocaleString('vi-VN')}</strong>
                    </div>
                </div>
            </div>
            <div class="bulk-seed-stepper">
                <button type="button" class="btn-glossy btn-cloud bulk-step-btn" onclick="Game.adjustBulkSeedQty(-1)" aria-label="Giảm 1">−</button>
                <input type="number" id="bulk-seed-qty" class="bulk-qty-input" min="1" max="9999" value="10" oninput="Game.updateBulkSeedSummary()" />
                <button type="button" class="btn-glossy btn-cloud bulk-step-btn" onclick="Game.adjustBulkSeedQty(1)" aria-label="Tăng 1">+</button>
            </div>
            <div class="bulk-seed-quick">
                <button type="button" class="btn-glossy btn-cloud btn-sm" onclick="Game.adjustBulkSeedQty(10)">+10</button>
                <button type="button" class="btn-glossy btn-cloud btn-sm" onclick="Game.adjustBulkSeedQty(50)">+50</button>
                <button type="button" class="btn-glossy btn-gold btn-sm" onclick="Game.setBulkSeedMax()">Tối đa (Max)</button>
            </div>
            <div id="bulk-seed-total" class="bulk-seed-total"></div>
            <div class="bulk-seed-actions">
                <button type="button" class="btn-glossy btn-cloud btn-sm" onclick="Game.closeBulkSeedModal()">Hủy</button>
                <button type="button" id="btn-confirm-bulk-seed" class="btn-glossy btn-green btn-sm" onclick="Game.confirmBulkSeedBuy()">✅ Xác Nhận Mua</button>
            </div>`;
        document.getElementById('bulk-seed-backdrop').classList.remove('hidden');
        this.updateBulkSeedSummary();
    },

    closeBulkSeedModal() {
        SoundFX.playClick();
        this._bulkSeedCode = null;
        document.getElementById('bulk-seed-backdrop')?.classList.add('hidden');
    },

    adjustBulkSeedQty(delta) {
        const inp = document.getElementById('bulk-seed-qty');
        if (!inp) return;
        SoundFX.playClick();
        const cur = Math.max(1, parseInt(inp.value, 10) || 1);
        inp.value = Math.max(1, Math.min(9999, cur + delta));
        this.updateBulkSeedSummary();
    },

    setBulkSeedMax() {
        const plant = this.getPlant(this._bulkSeedCode);
        const inp = document.getElementById('bulk-seed-qty');
        if (!plant || !inp || !this.state) return;
        SoundFX.playClick();
        const maxAfford = Math.max(1, Math.min(9999, Math.floor((this.state.user.gold || 0) / Math.max(1, plant.seed_price))));
        inp.value = maxAfford;
        this.updateBulkSeedSummary();
    },

    updateBulkSeedSummary() {
        const plant = this.getPlant(this._bulkSeedCode);
        const inp = document.getElementById('bulk-seed-qty');
        const totalEl = document.getElementById('bulk-seed-total');
        const confirmBtn = document.getElementById('btn-confirm-bulk-seed');
        if (!plant || !inp || !totalEl || !confirmBtn || !this.state) return;
        const qty = Math.max(1, Math.min(9999, parseInt(inp.value, 10) || 0));
        const total = qty * plant.seed_price;
        const gold = this.state.user.gold || 0;
        const enough = qty >= 1 && total <= gold;
        totalEl.classList.toggle('insufficient', !enough);
        totalEl.innerHTML = `
            <span>Tổng thanh toán:</span>
            <span><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${total.toLocaleString('vi-VN')} ${!enough ? '(Thiếu Vàng!)' : ''}</span>`;
        confirmBtn.disabled = !enough;
    },

    async confirmBulkSeedBuy() {
        const inp = document.getElementById('bulk-seed-qty');
        if (!inp || !this._bulkSeedCode) return;
        const qty = Math.max(1, Math.min(9999, parseInt(inp.value, 10) || 1));
        const ok = await this.buySeed(this._bulkSeedCode, qty);
        if (ok) this.closeBulkSeedModal();
    },

    buildWarehouseHTML() {
        const tab = this.activeSubTab || 'crops';
        const cfg = this.state.config;
        const inv = this.state.inventory || [];
        const items = inv.filter(i => {
            if (tab === 'crops') return i.item_type === 'crop';
            if (tab === 'products') return i.item_type === 'product';
            return i.item_type === 'pot' || i.item_type === 'special';
        });

        let html = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
            <div class="sub-tabs" style="margin:0;">
                <button class="sub-tab ${tab === 'crops' ? 'active' : ''}" onclick="Game.openModal('warehouse','crops')">🌸 Nông Sản</button>
                <button class="sub-tab ${tab === 'products' ? 'active' : ''}" onclick="Game.openModal('warehouse','products')">🧁 Thành Phẩm</button>
                <button class="sub-tab ${tab === 'other' ? 'active' : ''}" onclick="Game.openModal('warehouse','other')"><img src="assets/sprites/pot_royal_gold.png?v=202612301516" alt="" class="ui-inline-icon" /> Chậu & Hỗ Trợ</button>
            </div>
            <button class="btn-glossy btn-blue btn-sm" onclick="Game.upgradeWarehouse()">⬆️ Mở Rộng Kho (+${cfg.warehouse_upgrade_step} chỗ • <img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${cfg.warehouse_upgrade_cost})</button>
        </div>`;

        if (items.length === 0) {
            html += `<p style="text-align:center;padding:24px;font-weight:800;color:#7c5233;">Chưa có vật phẩm nào trong mục này.</p>`;
            return html;
        }

        html += `<div class="cards-grid">` + items.map(it => {
            const name = this.getItemName(it.item_type, it.item_code);
            let sellPrice = 0;
            if (it.item_type === 'crop') sellPrice = this.getPlant(it.item_code)?.sell_price || 10;
            if (it.item_type === 'product') sellPrice = this.getRecipe(it.item_code)?.sell_price || 50;
            return `
            <div class="item-card">
                <div class="item-card-top">
                    ${Sprites.itemIcon(it.item_type, it.item_code, this.state.catalog, 46)}
                    <div>
                        <div class="item-card-title">${name}</div>
                        <div class="item-card-sub">Số lượng: <strong>x${it.quantity}</strong></div>
                    </div>
                </div>
                ${sellPrice > 0 ? `
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button class="btn-glossy btn-amber btn-xs" onclick="Game.sellItem('${it.item_type}','${it.item_code}',1)">Bán 1 (<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${sellPrice})</button>
                    <button class="btn-glossy btn-green btn-xs" onclick="Game.sellItem('${it.item_type}','${it.item_code}',${it.quantity})">Bán hết (<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${sellPrice * it.quantity})</button>
                    <button class="btn-glossy btn-blue btn-xs" onclick="Game.promptMarketList('${it.item_type}','${it.item_code}',${it.quantity},${sellPrice})">🏪 Bày Chợ</button>
                </div>` : ''}
            </div>`;
        }).join('') + `</div>`;
        return html;
    },


    async sellItem(type, code, qty) {
        try {
            const res = await API.post('/api/warehouse/sell', { item_type: type, item_code: code, quantity: qty });
            SoundFX.playCoin();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async upgradeWarehouse() {
        try {
            const res = await API.post('/api/warehouse/upgrade', {});
            SoundFX.playLevelUp();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async promptMarketList(type, code, maxQty, basePrice) {
        const qtyStr = prompt(`Nhập số lượng muốn bày bán lên Chợ Trời (1 - ${maxQty}):`, String(Math.min(maxQty, 2)));
        if (!qtyStr) return;
        const qty = Math.max(1, Math.min(maxQty, parseInt(qtyStr, 10) || 1));
        const priceStr = prompt(`Nhập tổng giá Vàng muốn bán (gợi ý ${Math.round(basePrice * qty * 1.2)}):`, String(Math.round(basePrice * qty * 1.2)));
        if (!priceStr) return;
        const totalPrice = Math.max(10, parseInt(priceStr, 10) || basePrice * qty);
        try {
            const res = await API.post('/api/market/list', { item_type: type, item_code: code, quantity: qty, total_price: totalPrice });
            SoundFX.playCoin();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    buildMachinesHTML() {
        const now = this.nowSec();
        const lvl = this.state.user.level;
        const ownedMap = {};
        for (const um of this.state.user_machines || []) ownedMap[um.machine_code] = um;

        return this.state.catalog.machines.map(m => {
            const um = ownedMap[m.code];
            const recipes = this.state.catalog.recipes.filter(r => r.machine_code === m.code);
            if (!um) {
                const locked = lvl < m.unlock_level;
                return `
                <div class="order-card">
                    <div class="order-head">
                        <div class="order-npc">
                            ${Sprites.machine(m, false, 64)}
                            <div>
                                <div class="item-card-title">${m.name}</div>
                                <div class="item-card-sub">${m.description}</div>
                            </div>
                        </div>
                        <button class="btn-glossy ${locked ? 'btn-gray' : 'btn-amber'} btn-sm" ${locked ? 'disabled' : ''} onclick="Game.buildMachine('${m.code}')">
                            ${locked ? `🔒 Cấp ${m.unlock_level}` : `🔨 Xây Máy (<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${m.build_cost})`}
                        </button>
                    </div>
                </div>`;
            }

            let statusHtml = '';
            if (um.crafting_recipe) {
                const rec = this.getRecipe(um.crafting_recipe);
                const rem = Math.max(0, (um.craft_started_at || 0) + (um.craft_duration || 0) - now);
                if (rem <= 0) {
                    statusHtml = `
                    <div style="display:flex;align-items:center;gap:10px;background:#dcfce7;padding:10px;border-radius:12px;">
                        <strong>✨ Hoàn tất: ${rec?.name || um.crafting_recipe}!</strong>
                        <button class="btn-glossy btn-green btn-sm" onclick="Game.collectMachine('${m.code}')">🎁 Nhận Thành Phẩm</button>
                    </div>`;
                } else {
                    statusHtml = `
                    <div style="display:flex;align-items:center;justify-content:space-between;background:#fef3c7;padding:10px;border-radius:12px;">
                        <span>⏳ Đang chế biến <strong>${rec?.name}</strong> — còn <strong>${this.fmtTime(rem)}</strong></span>
                        <button class="btn-glossy btn-purple btn-xs" onclick="Game.instantMachine('${m.code}')">💎 Xong Ngay (1💎)</button>
                    </div>`;
                }
            } else {
                statusHtml = `<div class="cards-grid">` + recipes.map(r => {
                    const ings = Object.entries(r.ingredients);
                    const canCraft = ings.every(([pc, q]) => this.getInvQty('crop', pc) >= q);
                    return `
                    <div class="item-card">
                        <div class="item-card-top">
                            ${Sprites.itemIcon('product', r.code, this.state.catalog, 42)}
                            <div>
                                <div class="item-card-title">${r.name}</div>
                                <div class="item-card-sub">⏱ ${r.craft_time}s • Bán <img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${r.sell_price} • +${r.exp_reward} EXP</div>
                            </div>
                        </div>
                        <div class="item-tags">
                            ${ings.map(([pc, q]) => {
                                const have = this.getInvQty('crop', pc);
                                return `<span class="tag ${have >= q ? 'tag-green' : ''}">${this.getItemName('crop', pc)}: ${have}/${q}</span>`;
                            }).join('')}
                        </div>
                        <button class="btn-glossy ${canCraft ? 'btn-green' : 'btn-gray'} btn-xs" ${canCraft ? '' : 'disabled'} onclick="Game.craftRecipe('${r.code}')">
                            🔥 Chế Biến
                        </button>
                    </div>`;
                }).join('') + `</div>`;
            }

            return `
            <div class="order-card">
                <div class="order-head">
                    <div class="order-npc">
                        ${Sprites.machine(m, !!um.crafting_recipe, 64)}
                        <div>
                            <div class="item-card-title">${m.name}</div>
                            <div class="item-card-sub">${m.description}</div>
                        </div>
                    </div>
                </div>
                ${statusHtml}
            </div>`;
        }).join('');
    },

    async buildMachine(code) {
        try {
            const res = await API.post('/api/machines/build', { machine_code: code });
            SoundFX.playLevelUp();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) { SoundFX.playError(); this.toast(e.message, 'error'); }
    },
    async craftRecipe(code) {
        try {
            const res = await API.post('/api/machines/craft', { recipe_code: code });
            SoundFX.playPlant();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) { SoundFX.playError(); this.toast(e.message, 'error'); }
    },
    async collectMachine(code) {
        try {
            const res = await API.post('/api/machines/collect', { machine_code: code });
            SoundFX.playHarvest();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) { SoundFX.playError(); this.toast(e.message, 'error'); }
    },
    async instantMachine(code) {
        try {
            const res = await API.post('/api/machines/instant', { machine_code: code });
            SoundFX.playCoin();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) { SoundFX.playError(); this.toast(e.message, 'error'); }
    },

    buildOrdersHTML() {
        const orders = this.state.orders || [];
        if (orders.length === 0) return '<p>Đang tải đơn hàng mới...</p>';
        return orders.map(o => {
            const canDeliver = o.items.every(it => this.getInvQty(it.type, it.code) >= it.qty);
            return `
            <div class="order-card ${o.is_airship ? 'airship' : ''}">
                <div class="order-head">
                    <div class="order-npc">
                        ${Sprites.npcAvatar(o.npc_avatar, 50)}
                        <div>
                            <div class="item-card-title">${o.is_airship ? '🎈 ' : ''}${o.npc_name}</div>
                            <div class="item-card-sub">
                                Phần thưởng: <strong><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${o.reward_gold}</strong> • <strong>⭐ +${o.reward_exp} EXP</strong>
                                ${o.reward_diamonds > 0 ? ` • <strong>💎 +${o.reward_diamonds}</strong>` : ''}
                                ${o.is_airship ? ' • <strong>🔷 +2 Đá Nâng Cấp</strong>' : ''}
                            </div>
                        </div>
                    </div>
                    <div style="display:flex;gap:6px;">
                        ${!o.is_airship ? `<button class="btn-cloud btn-xs" onclick="Game.refreshOrder(${o.id})">🔄 Đổi Đơn</button>` : ''}
                        <button class="btn-glossy ${canDeliver ? 'btn-green' : 'btn-gray'} btn-sm" ${canDeliver ? '' : 'disabled'} onclick="Game.deliverOrder(${o.id})">
                            📦 Giao Hàng
                        </button>
                    </div>
                </div>
                <div class="order-reqs">
                    ${o.items.map(it => {
                        const have = this.getInvQty(it.type, it.code);
                        const ok = have >= it.qty;
                        return `<div class="req-pill ${ok ? 'enough' : 'missing'}">
                            ${Sprites.itemIcon(it.type, it.code, this.state.catalog, 24)}
                            <span>${this.getItemName(it.type, it.code)}: ${have}/${it.qty}</span>
                        </div>`;
                    }).join('')}
                </div>
            </div>`;
        }).join('');
    },

    async deliverOrder(id) {
        try {
            const res = await API.post('/api/orders/deliver', { order_id: id });
            SoundFX.playFanfare();
            this.applyState(res.state);
            this.toast(res.message);
            // Airship takeoff animation + golden coin rain to Top HUD!
            const airBtn = document.getElementById('sky-airship-btn');
            if (airBtn) {
                airBtn.classList.remove('airship-takeoff');
                void airBtn.offsetWidth;
                airBtn.classList.add('airship-takeoff');
                setTimeout(() => airBtn.classList.remove('airship-takeoff'), 2300);
            }
            for (let i = 0; i < 5; i++) {
                setTimeout(() => {
                    this.spawnFlyToHUD(0, 'assets/ui/icon_gold.png?v=202612301516', 'hud-gold-pill');
                    if (i % 2 === 0) this.spawnFlyToHUD(0, 'assets/ui/icon_exp.png?v=202612301516', 'hud-exp-pill');
                }, i * 95);
            }
        } catch (e) { SoundFX.playError(); this.toast(e.message, 'error'); }
    },
    async refreshOrder(id) {
        try {
            const res = await API.post('/api/orders/refresh', { order_id: id });
            SoundFX.playClick();
            this.applyState(res.state);
            this.toast(res.message, 'info');
        } catch (e) { SoundFX.playError(); this.toast(e.message, 'error'); }
    },

    buildMarketHTML() {
        const list = this.state.market_listings || [];
        const myId = this.state.user.id;
        let html = `<p style="font-size:13px;font-weight:700;color:#6b3b1f;margin-bottom:12px;">Mua bán nông sản & thành phẩm giữa các tài khoản trên máy local! Để đăng bán, vào <strong>Kho Chứa → Bày Chợ</strong>.</p>`;
        if (list.length === 0) {
            return html + `<p style="text-align:center;padding:24px;font-weight:800;">Chợ Trời hiện chưa có sạp hàng nào. Hãy là người đầu tiên bày bán!</p>`;
        }
        html += `<div class="cards-grid">` + list.map(m => {
            const isMine = m.seller_id === myId;
            return `
            <div class="item-card">
                <div class="item-card-top">
                    ${Sprites.itemIcon(m.item_type, m.item_code, this.state.catalog, 44)}
                    <div>
                        <div class="item-card-title">${this.getItemName(m.item_type, m.item_code)} x${m.quantity}</div>
                        <div class="item-card-sub">Người bán: <strong>${m.seller_name}</strong></div>
                    </div>
                </div>
                ${isMine
                    ? `<button class="btn-glossy btn-red btn-xs" onclick="Game.cancelMarket(${m.id})">Thu Hồi (<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${m.total_price})</button>`
                    : `<button class="btn-glossy btn-green btn-sm" onclick="Game.buyMarket(${m.id})">Mua Ngay (<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${m.total_price})</button>`}
            </div>`;
        }).join('') + `</div>`;
        return html;
    },


    async buyMarket(id) {
        try {
            const res = await API.post('/api/market/buy', { listing_id: id });
            SoundFX.playCoin();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) { SoundFX.playError(); this.toast(e.message, 'error'); }
    },
    async cancelMarket(id) {
        try {
            const res = await API.post('/api/market/cancel', { listing_id: id });
            SoundFX.playClick();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) { SoundFX.playError(); this.toast(e.message, 'error'); }
    },

    buildSyncHTML() {
        const gid = window.CloudSync ? CloudSync.getOrCreateGardenId(this.state?.user?.username) : '------';
        const connected = !!(window.CloudSync && CloudSync.ready);
        return `
        <div class="garden-id-box">
            <div>
                <div style="font-size:12px;font-weight:800;color:#78350f;">🔑 MÃ ID KHU VƯỜN CỦA BẠN (PC ↔ iPhone)</div>
                <div class="garden-id-code" id="my-garden-id-text">${gid}</div>
                <div style="font-size:11.5px;font-weight:800;color:${connected ? '#15803d' : '#b91c1c'};">
                    ${connected ? '🟢 Đang đồng bộ thời gian thực với Firebase Cloud' : '🔴 Chưa kết nối Firebase (đang lưu dự phòng localStorage)'}
                </div>
            </div>
            <button class="btn-glossy btn-gold btn-sm" onclick="Game.copyGardenId('${gid}')">📋 Copy Mã ID</button>
        </div>

        <div class="item-card" style="margin-bottom:12px;">
            <div class="item-card-title">🔋 Chế Độ Đồ Họa & Tiết Kiệm Pin (Chống Nóng Điện Thoại)</div>
            <p class="item-card-sub">
                Đang bật: <strong>${this.getGraphicsMode() === 'battery' ? '🌿 Tiết Kiệm Pin (Mượt & Mát máy — khuyên dùng cho iPhone)' : '✨ Đẹp Tối Đa (Full hiệu ứng)'}</strong>
            </p>
            <div style="margin-top:6px;">
                <button class="btn-glossy ${this.getGraphicsMode() === 'battery' ? 'btn-green' : 'btn-gold'} btn-sm" onclick="Game.toggleGraphicsMode()">
                    ${this.getGraphicsMode() === 'battery' ? '✨ Chuyển sang Đẹp Tối Đa' : '🔋 Chuyển sang Tiết Kiệm Pin'}
                </button>
            </div>
        </div>

        <div class="item-card" style="margin-bottom:12px;">
            <div class="item-card-title">🔑 Đổi Mật Khẩu Tài Khoản (<code>${this.state?.user?.username || ''}</code>)</div>
            <p class="item-card-sub">Áp dụng cho tất cả tài khoản kể cả <strong>Admin</strong> và tự động đồng bộ mật khẩu mới lên đám mây Firebase.</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
                <input type="password" id="chg-old-pass" placeholder="Mật khẩu hiện tại"
                       style="flex:1;min-width:130px;padding:8px 11px;border-radius:14px;border:2px solid #dfb46e;font-weight:800;font-size:13.5px;" />
                <input type="password" id="chg-new-pass" placeholder="Mật khẩu mới (>= 4 ký tự)"
                       style="flex:1;min-width:130px;padding:8px 11px;border-radius:14px;border:2px solid #dfb46e;font-weight:800;font-size:13.5px;" />
                <input type="password" id="chg-confirm-pass" placeholder="Nhập lại mật khẩu mới"
                       style="flex:1;min-width:130px;padding:8px 11px;border-radius:14px;border:2px solid #dfb46e;font-weight:800;font-size:13.5px;" />
                <button class="btn-glossy btn-green btn-sm" onclick="Game.changePassword()">🔑 Đổi Mật Khẩu</button>
            </div>
        </div>

        <div class="item-card" style="margin-bottom:12px;">
            <div class="item-card-title">🔐 Gắn Tài Khoản & Mật Khẩu cho khu vườn này</div>
            <p class="item-card-sub">Nếu bạn vào bằng <strong>Chơi Ngay</strong>, hãy đặt Tên đăng nhập & Mật khẩu tại đây để đăng nhập trực tiếp trên mọi thiết bị mà không cần nhớ Mã ID!</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
                <input type="text" id="bind-acc-user" placeholder="Tên đăng nhập (vd: jack99)" maxlength="24"
                       style="flex:1;min-width:140px;padding:8px 11px;border-radius:14px;border:2px solid #dfb46e;font-weight:800;font-size:14px;" />
                <input type="password" id="bind-acc-pass" placeholder="Mật khẩu (>= 4 ký tự)"
                       style="flex:1;min-width:140px;padding:8px 11px;border-radius:14px;border:2px solid #dfb46e;font-weight:800;font-size:14px;" />
                <button class="btn-glossy btn-purple btn-sm" onclick="Game.bindCloudAccount()">🔗 Liên Kết Tài Khoản</button>
            </div>
        </div>

        <div class="item-card" style="margin-bottom:12px;">
            <div class="item-card-title">📱 Hoặc nhập Mã ID từ thiết bị khác để đồng bộ chung 1 vườn</div>
            <p class="item-card-sub">Nhập mã 6 ký tự từ máy tính hoặc iPhone để tải toàn bộ tầng mây, chậu, hoa và đồ trang trí về máy này!</p>
            <div style="display:flex;gap:8px;margin-top:6px;">
                <input type="text" id="sync-restore-input" placeholder="Nhập Mã ID 6 ký tự (VD: ${gid})" maxlength="6"
                       style="flex:1;padding:9px 12px;border-radius:14px;border:2px solid #dfb46e;font-weight:900;text-transform:uppercase;font-size:15px;" />
                <button class="btn-glossy btn-green btn-sm" onclick="Game.syncRestoreGarden()">☁️ Khôi Phục Vườn</button>
            </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <button class="btn-cloud btn-sm" onclick="Game.forceCloudBackup()">⬆️ Lưu Đám Mây Ngay</button>
            <span style="font-size:12px;font-weight:800;color:#7c5233;">Nhà vườn: <strong>${this.state?.user?.display_name}</strong></span>
        </div>`;
    },

    copyGardenId(gid) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(gid).catch(() => {});
        }
        SoundFX.playCoin();
        this.toast(`📋 Đã copy Mã ID vườn: ${gid}!`);
    },

    async forceCloudBackup() {
        if (!window.CloudSync) return;
        const ok = await CloudSync.pushNow(this.state);
        if (ok) {
            SoundFX.playFanfare();
            this.toast('☁️ Đã đồng bộ toàn bộ khu vườn lên Firebase!');
        } else {
            this.toast('Không thể kết nối Firebase lúc này', 'error');
        }
    },

    async changePassword() {
        const oldP = document.getElementById('chg-old-pass')?.value || '';
        const newP = document.getElementById('chg-new-pass')?.value || '';
        const confP = document.getElementById('chg-confirm-pass')?.value || '';
        if (!oldP || !newP) {
            this.toast('Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới!', 'error');
            return;
        }
        if (newP.length < 4) {
            this.toast('Mật khẩu mới phải có ít nhất 4 ký tự!', 'error');
            return;
        }
        if (newP !== confP) {
            this.toast('Xác nhận mật khẩu mới không khớp!', 'error');
            return;
        }
        try {
            const u = this.state?.user;
            if (window.CloudSync && CloudSync.ready && u?.username) {
                await CloudSync.changePassword(u.username, oldP, newP, u.display_name, u.role);
            }
            await API.post('/api/auth/change-password', { old_password: oldP, new_password: newP });
            SoundFX.playFanfare();
            document.getElementById('chg-old-pass').value = '';
            document.getElementById('chg-new-pass').value = '';
            document.getElementById('chg-confirm-pass').value = '';
            this.toast('🔑 Đổi mật khẩu thành công và đã đồng bộ đám mây!');
        } catch (err) {
            SoundFX.playError();
            this.toast(err.message, 'error');
        }
    },

    async bindCloudAccount() {
        if (!window.CloudSync || !CloudSync.ready) {
            this.toast('Chưa kết nối được Firebase!', 'error');
            return;
        }
        const u = (document.getElementById('bind-acc-user')?.value || '').trim().toLowerCase();
        const p = document.getElementById('bind-acc-pass')?.value || '';
        const gid = CloudSync.getOrCreateGardenId(this.state?.user?.username);
        try {
            await CloudSync.pushNow(this.state);
            await CloudSync.bindAccount(u, p, gid, this.state?.user?.display_name, this.state?.user?.role);
            SoundFX.playFanfare();
            this.toast(`🔗 Đã gắn tài khoản "${u}" thành công! Từ nay bạn có thể Đăng Nhập bằng "${u}" trên mọi máy!`);
        } catch (err) {
            SoundFX.playError();
            this.toast(err.message, 'error');
        }
    },

    async syncRestoreGarden() {
        const gid = (document.getElementById('sync-restore-input')?.value || '').trim().toUpperCase();
        if (!window.CloudSync) return;
        try {
            const chk = await CloudSync.checkActiveSession(gid);
            if (chk.conflict) {
                const takeover = await this.promptSessionConflict(chk.session?.deviceLabel || 'thiết bị khác');
                if (!takeover) return;
                await CloudSync.requestForceSaveAndClaim(gid);
            } else {
                await CloudSync.claimActiveSession(gid);
            }
            const cdata = await CloudSync.fetchGarden(gid);
            CloudSync.setGardenId(gid, this.state.user.username);
            if (cdata.decor) CloudDecor.save(cdata.decor);
            PetInventory.syncFromCloud(cdata);
            CloudSync._isApplyingRemote = true;
            CloudSync._lastAppliedRemoteAt = Number(cdata.updatedAt || Date.now());
            const imp = await API.post('/api/cloud/import', { cloud_data: cdata });
            CloudSync._isApplyingRemote = false;
            this.hideSessionDialog();
            SoundFX.playFanfare();
            this.closeModal();
            this.applyState(imp.state);
            this.initCloudSyncForUser(true);
            this.toast(`☁️ Đã đồng bộ thành công vườn "${cdata.displayName}" (${gid})!`);
        } catch (err) {
            SoundFX.playError();
            this.toast(err.message, 'error');
        }
    },

    async loadCloudFriends() {
        if (!window.CloudSync || !CloudSync.ready) return;
        const list = await CloudSync.listAllGardens();
        this.cloudFriends = list;
        if (this.activeModal === 'friends') {
            document.getElementById('modal-body').innerHTML = this.buildFriendsHTML();
        } else if (this.activeModal === 'leaderboard') {
            document.getElementById('modal-body').innerHTML = this.buildLeaderboardHTML();
        }
    },

    buildLeaderboardHTML() {
        const myGid = window.CloudSync ? CloudSync.gardenId : '';
        const tab = this.lbTab || 'level';
        const raw = [...(this.cloudFriends || [])];
        if (raw.length === 0) {
            return `<div style="text-align:center;padding:24px;font-weight:800;color:#7c5233;">🏆 Đang tải Bảng Xếp Hạng từ Firebase Realtime...</div>`;
        }
        const sorted = tab === 'gold'
            ? raw.sort((a, b) => (b.gold || 0) - (a.gold || 0) || (b.level || 1) - (a.level || 1))
            : raw.sort((a, b) => (b.level || 1) - (a.level || 1) || (b.exp || 0) - (a.exp || 0));

        const medals = ['🥇', '🥈', '🥉'];
        return `
        <div class="sub-tabs">
            <button class="tab-btn ${tab === 'level' ? 'active' : ''}" onclick="Game.lbTab='level'; Game.renderModalContent()">⭐ Top Cấp Độ</button>
            <button class="tab-btn ${tab === 'gold' ? 'active' : ''}" onclick="Game.lbTab='gold'; Game.renderModalContent()"><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />Đại Gia Mây</button>
        </div>` + sorted.slice(0, 20).map((g, idx) => {
            const isMe = g.gardenId === myGid;
            const rankClass = idx < 3 ? `rank-card-${idx + 1}` : '';
            const medalHtml = idx < 3
                ? `<div class="rank-medal">${medals[idx]}</div>`
                : `<div class="level-badge" style="width:36px;height:36px;font-size:14px;">#${idx + 1}</div>`;
            const ready = g.stats?.readyCount || 0;
            const bugs = g.stats?.bugsCount || 0;
            return `
            <div class="order-card ${rankClass}" style="padding:10px 14px;">
                <div class="order-head">
                    <div class="order-npc">
                        ${medalHtml}
                        <div>
                            <div class="item-card-title">${g.displayName} ${isMe ? '<span class="tag tag-amber">Bạn</span>' : ''} <code style="font-size:11px;color:#7c4a21;">#${g.gardenId}</code></div>
                            <div class="item-card-sub">
                                <strong>Cấp ${g.level || 1}</strong> (${g.exp || 0} EXP) • <strong><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${(g.gold || 0).toLocaleString('vi-VN')}</strong>
                                ${ready > 0 ? ` • <span class="tag tag-green">🌸 ${ready} chín</span>` : ''}
                                ${bugs > 0 ? ` • <span class="tag" style="background:#fee2e2;color:#b91c1c;">🐛 ${bugs} sâu</span>` : ''}
                            </div>
                        </div>
                    </div>
                    ${!isMe ? `<button class="btn-glossy btn-blue btn-sm" onclick="Game.visitCloudFriend('${g.gardenId}')">🏡 Ghé Thăm</button>` : ''}
                </div>
            </div>`;
        }).join('');
    },

    buildFriendsHTML() {
        const myGid = window.CloudSync ? CloudSync.gardenId : '';
        const list = this.cloudFriends || [];
        if (list.length === 0) {
            return `<div style="text-align:center;padding:24px;font-weight:800;color:#7c5233;">☁️ Đang tải danh sách Nhà Vườn từ Firebase Realtime...</div>`;
        }
        return `
        <p style="font-size:12.5px;font-weight:800;color:#6b3b1f;margin-bottom:10px;">
            🌐 Danh sách Nhà Vườn trực tuyến (${list.length}) — Ghé thăm để <strong>💧 Tưới nước hộ (+20<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />, +10 EXP)</strong> & <strong>🥅 Bắt sâu hộ (+30<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />, +15 EXP)</strong> tối đa 5 lượt/ngày mỗi bạn!
        </p>` + list.map((g, idx) => {
            const isMe = g.gardenId === myGid;
            const bugs = g.stats?.bugsCount || 0;
            const ready = g.stats?.readyCount || 0;
            const usedHelps = window.CloudSync ? CloudSync.getHelpsUsedToday(g.gardenId) : 0;
            return `
            <div class="order-card" style="padding:10px 14px;">
                <div class="order-head">
                    <div class="order-npc">
                        <div class="level-badge" style="width:36px;height:36px;font-size:15px;">#${idx + 1}</div>
                        <div>
                            <div class="item-card-title">${g.displayName} ${isMe ? '<span class="tag tag-amber">Vườn của bạn</span>' : ''} <code style="font-size:11px;color:#7c4a21;">#${g.gardenId}</code></div>
                            <div class="item-card-sub">
                                Cấp ${g.level || 1} • ☁️ ${g.floors_unlocked || 2} tầng • <img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${(g.gold || 0).toLocaleString('vi-VN')}
                                ${bugs > 0 ? ` • <span class="tag" style="background:#fee2e2;color:#b91c1c;">🐛 ${bugs} sâu bọ</span>` : ''}
                                ${ready > 0 ? ` • <span class="tag tag-green">🌸 ${ready} hoa chín</span>` : ''}
                            </div>
                        </div>
                    </div>
                    ${!isMe ? `
                        <button class="btn-glossy btn-blue btn-sm" onclick="Game.visitCloudFriend('${g.gardenId}')">
                            🏡 Ghé Thăm ${usedHelps > 0 ? `(${usedHelps}/5)` : ''}
                        </button>
                    ` : ''}
                </div>
            </div>`;
        }).join('');
    },

    patchSlotDOM(slot, isVisiting = !!this.visitingFriend) {
        if (!slot) return;
        const el = document.querySelector(`.garden-slot[data-slot-id="${slot.id}"]`);
        if (!el) return;
        const tmp = document.createElement('div');
        tmp.innerHTML = this.renderSlotHTML(slot, isVisiting).trim();
        const fresh = tmp.firstElementChild;
        if (fresh) el.replaceWith(fresh);
    },

    async visitCloudFriend(friendGid) {
        if (!window.CloudSync) return;
        try {
            const gid = String(friendGid || '').trim().toUpperCase();
            // Use cached garden data immediately (0ms!) if already fetched in Friends/Leaderboard
            let data = CloudSync.getCachedGarden(gid);
            if (!data) {
                data = await CloudSync.fetchGarden(gid);
            }
            const toSlots = (raw) => Array.isArray(raw) ? raw.filter(Boolean) : Object.values(raw || {}).filter(Boolean);
            this.visitingFriend = {
                gardenId: gid,
                updatedAt: data.updatedAt || 0,
                owner: {
                    id: gid,
                    display_name: data.displayName || 'Nhà Vườn',
                    level: data.level || 1,
                    floors_unlocked: data.floors_unlocked || 2,
                },
                garden_slots: toSlots(data.garden_slots),
                decor: data.decor || { owned: [], floors: {} },
                ownedPets: Array.isArray(data.ownedPets) ? data.ownedPets : null,
            };
            this.closeModal();
            document.getElementById('bottom-dock')?.classList.add('hidden');
            document.getElementById('blindbag-inbox-btn')?.classList.add('hidden');
            this.updateVisitBanner();
            document.getElementById('visit-banner').classList.remove('hidden');
            this.renderGarden();

            let friendUpdateTimer = null;
            CloudSync.listenFriendGarden(gid, (liveData) => {
                if (!this.visitingFriend || this.visitingFriend.gardenId !== gid) return;
                const nextUpdatedAt = liveData.updatedAt || 0;
                if (nextUpdatedAt && nextUpdatedAt === this.visitingFriend.updatedAt) return;
                clearTimeout(friendUpdateTimer);
                friendUpdateTimer = setTimeout(() => {
                    if (!this.visitingFriend || this.visitingFriend.gardenId !== gid) return;
                    this.visitingFriend.updatedAt = nextUpdatedAt;

                    const prevFloors = this.visitingFriend.owner.floors_unlocked;
                    const prevSlots = this.visitingFriend.garden_slots || [];
                    const nextSlots = toSlots(liveData.garden_slots);
                    const nextFloors = liveData.floors_unlocked || 2;
                    this.visitingFriend.owner.level = liveData.level || 1;
                    this.visitingFriend.owner.floors_unlocked = nextFloors;
                    this.visitingFriend.garden_slots = nextSlots;
                    this.visitingFriend.decor = liveData.decor || { owned: [], floors: {} };
                    this.visitingFriend.ownedPets = Array.isArray(liveData.ownedPets) ? liveData.ownedPets : null;
                    this.updateVisitBanner();

                    if (prevFloors !== nextFloors || prevSlots.length !== nextSlots.length) {
                        this.renderGarden();
                        return;
                    }
                    // Diff-patch ONLY slots currently hydrated in the sliding window (0 flicker, 0 lag!)
                    const prevMap = new Map(prevSlots.map(s => [Number(s.id), s]));
                    for (const s of nextSlots) {
                        if (this._hydratedFloors && !this._hydratedFloors.has(s.floor_index)) continue;
                        const old = prevMap.get(Number(s.id));
                        if (!old || old.has_bug !== s.has_bug || old.stolen_once !== s.stolen_once ||
                            old.watered !== s.watered || old.plant_code !== s.plant_code ||
                            old.pot_code !== s.pot_code || old.grow_duration !== s.grow_duration) {
                            this.patchSlotDOM(s, true);
                        }
                    }
                }, 1500);
            });
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    updateVisitBanner() {
        if (!this.visitingFriend) return;
        const gid = this.visitingFriend.gardenId;
        const used = window.CloudSync ? CloudSync.getHelpsUsedToday(gid) : 0;
        const stolen = window.CloudSync ? CloudSync.getStealsUsedToday(gid) : 0;
        document.getElementById('visit-owner-name').textContent = this.visitingFriend.owner.display_name;
        document.getElementById('visit-owner-level').textContent = this.visitingFriend.owner.level;
        const qEl = document.getElementById('visit-help-quota');
        if (qEl) qEl.textContent = `Giúp: ${used}/5`;
        const sEl = document.getElementById('visit-steal-quota');
        if (sEl) sEl.textContent = `Trộm: ${stolen}/3`;
        const btnW = document.getElementById('btn-help-friend');
        const btnB = document.getElementById('btn-bug-friend');
        const btnS = document.getElementById('btn-steal-friend');
        const btnBB = document.getElementById('btn-blindbag-friend');
        const bbQuotaEl = document.getElementById('visit-blindbag-quota');
        const bbRem = window.CloudSync ? CloudSync.getBlindBagRemainingToday(this._cloudBlindBagSentDate || '') : 1;
        if (btnW) btnW.disabled = used >= 5;
        if (btnB) btnB.disabled = used >= 5;
        if (btnS) btnS.disabled = stolen >= 3;
        if (bbQuotaEl) bbQuotaEl.textContent = `${bbRem}/1`;
        if (btnBB) {
            btnBB.disabled = bbRem <= 0;
            btnBB.title = bbRem > 0 ? 'Tặng 1 Túi Mù miễn phí hôm nay (+30 EXP)' : 'Hôm nay bạn đã tặng hết lượt miễn phí (0/1)';
        }
    },

    onBlindBagsUpdate(bags, cloudSentDate = '') {
        this.pendingBlindBags = Array.isArray(bags) ? bags : [];
        if (cloudSentDate) this._cloudBlindBagSentDate = cloudSentDate;
        const btn = document.getElementById('blindbag-inbox-btn');
        const cnt = document.getElementById('blindbag-inbox-count');
        if (btn && cnt) {
            const n = this.pendingBlindBags.length;
            cnt.textContent = n;
            btn.classList.toggle('hidden', n === 0 || !!this.visitingFriend);
        }
        if (this.visitingFriend) this.updateVisitBanner();
    },

    openBlindBagSendModal() {
        if (!this.visitingFriend) return;
        const ownerName = this.visitingFriend.owner.display_name || 'Chủ Vườn';
        const rem = window.CloudSync ? CloudSync.getBlindBagRemainingToday(this._cloudBlindBagSentDate || '') : 1;
        this.activeModal = 'blindbag_send';
        document.getElementById('modal-title').textContent = `🎁 Tặng Túi Mù cho ${ownerName}`;
        document.getElementById('modal-body').innerHTML = `
        <div class="blindbag-modal-wrap">
            <div class="blindbag-hero-glow">
                <img src="assets/ui/blind_bag.png?v=202612301516" alt="Túi Mù Bí Ẩn" class="blindbag-hero-img" draggable="false" />
            </div>
            <h3 class="blindbag-title">Tặng Túi Mù cho ${ownerName}</h3>
            <p class="blindbag-desc">"Túi mù sẽ ngẫu nhiên tất cả vật phẩm từ dỏm cho tới cực xịn. Tùy vào nhân phẩm của chủ vườn. He he he"</p>
            <div class="blindbag-quota-pill ${rem > 0 ? 'has-free' : 'used-up'}">
                ${rem > 0 ? '✨ Lượt miễn phí hôm nay: <strong>1/1 Free</strong> • Người tặng nhận <strong>+30 EXP</strong>' : '⏳ Hôm nay bạn đã dùng hết lượt miễn phí (0/1) — Reset lúc 00:00'}
            </div>
            <div class="blindbag-actions">
                <button class="btn-glossy btn-cloud" onclick="Game.closeModal()">Để Sau</button>
                <button id="btn-confirm-send-blindbag" class="btn-glossy btn-gold" onclick="Game.confirmSendBlindBag()" ${rem > 0 ? '' : 'disabled'}>
                    ${rem > 0 ? '🎁 Tặng Ngay (Miễn phí 1/1)' : 'Đã Dùng Hết Lượt (0/1)'}
                </button>
            </div>
        </div>`;
        document.getElementById('modal-backdrop').classList.remove('hidden');
        this.updatePausedClass();
        SoundFX.playClick();
    },

    async confirmSendBlindBag() {
        if (!this.visitingFriend || !window.CloudSync || this._sendingBlindBag) return;
        this._sendingBlindBag = true;
        const btn = document.getElementById('btn-confirm-send-blindbag');
        if (btn) btn.disabled = true;
        try {
            const ownerName = this.visitingFriend.owner.display_name || 'Chủ Vườn';
            await CloudSync.sendBlindBag(this.visitingFriend.gardenId, this.state?.user?.display_name);
            const reward = await API.post('/api/friends/blindbag-send-reward', { exp: 30 });
            if (reward?.state) this.applyState(reward.state);
            SoundFX.playFanfare();
            this.updateVisitBanner();
            this.closeModal();
            this.toast(`🎁 Đã gửi tặng 1 Túi Mù bí ẩn cho ${ownerName}! Bạn nhận +30 EXP!`);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
            if (btn) btn.disabled = false;
        } finally {
            this._sendingBlindBag = false;
        }
    },

    _renderBlindBagPrizeArt(res) {
        if (res.prize_type === 'gold') {
            return `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="bb-prize-img" />`;
        }
        if (res.prize_type === 'diamonds') {
            return this._diamondIconSVG(76);
        }
        if (res.prize_type === 'pot') {
            const potObj = this.getPot(res.prize_code);
            return Sprites.pot(potObj || { code: res.prize_code, name: res.prize_name }, 0, 86);
        }
        if (res.prize_type === 'seed') {
            const pl = this.getPlant(res.prize_code);
            return Sprites.plant(pl || { code: res.prize_code, name: res.prize_name }, 3, 76);
        }
        if (res.prize_code === 'fertilizer') {
            return `<img src="assets/ui/item_magic_dust.png?v=202612301516" alt="Phân Bón" class="bb-prize-img" />`;
        }
        if (res.prize_code === 'upgrade_stone') {
            return `<img src="assets/ui/item_star_stone.png?v=202612301516" alt="Đá Nâng Cấp" class="bb-prize-img" />`;
        }
        return `<img src="assets/ui/blind_bag.png?v=202612301516" alt="" class="bb-prize-img" />`;
    },

    openBlindBagUnboxModal() {
        const bags = this.pendingBlindBags || [];
        if (!bags.length) {
            this.toast('Bạn không còn Túi Mù nào chưa khui!', 'info');
            return;
        }
        const bag = bags[0];
        this._activeBlindBag = bag;
        this.activeModal = 'blindbag_unbox';
        document.getElementById('modal-title').textContent = `🎁 Khui Túi Mù Bí Ẩn (${bags.length} túi)`;
        document.getElementById('modal-body').innerHTML = `
        <div class="blindbag-modal-wrap" id="blindbag-unbox-stage">
            <div class="blindbag-sender-tag">💌 Quà tặng từ nhà vườn: <strong>${bag.fromName || 'Bạn Bè'}</strong></div>
            <div class="blindbag-hero-glow" id="bb-unbox-hero">
                <img src="assets/ui/blind_bag.png?v=202612301516" alt="Túi Mù" class="blindbag-hero-img" id="bb-unbox-img" draggable="false" />
            </div>
            <p class="blindbag-desc">"Túi mù sẽ ngẫu nhiên tất cả vật phẩm từ dỏm cho tới cực xịn. Tùy vào nhân phẩm của chủ vườn. He he he"</p>
            <div class="blindbag-actions">
                <button id="btn-do-unbox-blindbag" class="btn-glossy btn-gold btn-lg" onclick="Game.unboxCurrentBlindBag()">
                    ✨ Khui Túi Mù Ngay!
                </button>
            </div>
        </div>`;
        document.getElementById('modal-backdrop').classList.remove('hidden');
        this.updatePausedClass();
        SoundFX.playClick();
    },

    async unboxCurrentBlindBag() {
        if (this._unboxingBlindBag || !this._activeBlindBag) return;
        this._unboxingBlindBag = true;
        const bag = this._activeBlindBag;
        const btn = document.getElementById('btn-do-unbox-blindbag');
        const hero = document.getElementById('bb-unbox-hero');
        if (btn) {
            btn.disabled = true;
            btn.textContent = '🎲 Đang kiểm tra nhân phẩm...';
        }
        if (hero) hero.classList.add('unboxing-shake');
        SoundFX.playDrumroll();

        // Roll prize & remove from Firebase in parallel while the 1.5s suspense animation plays!
        let res = null;
        let err = null;
        const apiPromise = (async () => {
            try {
                res = await API.post('/api/friends/blindbag-open', { bag_id: bag.id });
                if (window.CloudSync) await CloudSync.claimBlindBag(bag.id);
            } catch (e) {
                err = e;
            }
        })();

        await Promise.all([apiPromise, new Promise(r => setTimeout(r, 1500))]);
        this._unboxingBlindBag = false;

        if (err || !res) {
            SoundFX.playError();
            this.toast(err?.message || 'Không thể khui Túi Mù lúc này!', 'error');
            if (hero) hero.classList.remove('unboxing-shake');
            if (btn) { btn.disabled = false; btn.textContent = '✨ Khui Túi Mù Ngay!'; }
            return;
        }

        // Remove opened bag locally right away so badge updates immediately
        this.pendingBlindBags = (this.pendingBlindBags || []).filter(b => b.id !== bag.id);
        this.onBlindBagsUpdate(this.pendingBlindBags);
        if (res.state) this.applyState(res.state);
        SoundFX.playJackpotReveal(res.rarity);

        const stage = document.getElementById('blindbag-unbox-stage');
        const moreCount = this.pendingBlindBags.length;
        if (stage) {
            stage.innerHTML = `
            <div class="blindbag-reveal-card rarity-${res.rarity}">
                <div class="bb-rarity-badge rarity-${res.rarity}">${res.rarity_label}</div>
                <div class="bb-prize-art">${this._renderBlindBagPrizeArt(res)}</div>
                <div class="bb-prize-name">${res.amount > 1 && res.prize_type !== 'gold' && res.prize_type !== 'diamonds' ? `x${res.amount} ` : ''}${res.prize_name}</div>
                <div class="bb-prize-sub">Đã tự động cộng thẳng vào kho của bạn!</div>
            </div>
            <div class="blindbag-actions">
                ${moreCount > 0
                    ? `<button class="btn-glossy btn-gold" onclick="Game.openBlindBagUnboxModal()">🎁 Khui Tiếp (${moreCount} túi)</button>`
                    : `<button class="btn-glossy btn-green" onclick="Game.closeModal()">🎉 Tuyệt Vời!</button>`}
            </div>`;
        }
        this.toast(`🎁 Khui Túi Mù trúng: ${res.amount > 1 && res.prize_type !== 'gold' && res.prize_type !== 'diamonds' ? `x${res.amount} ` : ''}${res.prize_name}!`);
    },

    showPetBubble(floorIdx, text, isAlert = false, doJump = true, durationMs = null) {
        const petEl = document.getElementById(`cloud-pet-${floorIdx}`);
        const bubble = document.getElementById(`pet-bubble-${floorIdx}`);
        if (petEl && doJump) {
            petEl.classList.remove('pet-happy-jump');
            void petEl.offsetWidth;
            petEl.classList.add('pet-happy-jump');
            clearTimeout(petEl._jumpTimer);
            petEl._jumpTimer = setTimeout(() => petEl.classList.remove('pet-happy-jump'), 750);
        }
        if (bubble) {
            bubble.textContent = text;
            bubble.classList.toggle('alert-bubble', isAlert);
            bubble.classList.remove('hidden');
            clearTimeout(bubble._hideTimer);
            const hideAfter = durationMs || (isAlert ? 3200 : 2500);
            bubble._hideTimer = setTimeout(() => bubble.classList.add('hidden'), hideAfter);
        }
    },

    // Single central pet chatter & natural walk/idle rhythm timer (every 4.5s — zero per-pet timers!)
    startPetChatterLoop() {
        this.stopPetChatterLoop();
        this._petChatterTimer = setInterval(() => {
            if (document.hidden || document.body.classList.contains('game-paused') || this.activeModal) return;
            const lanes = Array.from(document.querySelectorAll('.cloud-floor.floor-in-focus .cloud-pet-lane, .cloud-floor:not(.offscreen-paused) .cloud-pet-lane'));
            const unique = [...new Set(lanes)];
            if (!unique.length) return;
            const count = Math.min(unique.length, Math.random() < 0.45 ? 2 : 1);
            const shuffled = unique.sort(() => Math.random() - 0.5).slice(0, count);
            shuffled.forEach((lane, i) => {
                if (lane.dataset.state === 'hungry') return;
                const fl = Number(lane.dataset.petFloor);
                const instId = lane.dataset.petInstance;
                const isVis = lane.dataset.visiting === '1';
                const petInfo = isVis
                    ? PetInventory.getByInstanceId(instId, this.visitingFriend?.ownedPets || null, this.visitingFriend?.decor || {})
                    : PetInventory.getByInstanceId(instId);
                if (!petInfo || !PetInventory.isFed(petInfo)) return;
                const bubble = document.getElementById(`pet-bubble-${fl}`);
                // Naturally rest in idle breathe mode occasionally (35% chance for 3.2s) then resume walking!
                if (lane.dataset.state !== 'idle' && Math.random() < 0.35) {
                    lane.dataset.state = 'idle';
                    clearTimeout(lane._idleTimer);
                    lane._idleTimer = setTimeout(() => {
                        lane.dataset.state = 'walking';
                    }, 3200);
                }
                if (bubble && bubble.classList.contains('hidden')) {
                    setTimeout(() => {
                        if (!document.hidden && !this.activeModal) {
                            this.showPetBubble(fl, `${petInfo.displayName}: ${petInfo.displaySound}~`, false, false, 2500);
                        }
                    }, i * 350);
                }
            });
        }, 4500);
    },

    stopPetChatterLoop() {
        if (this._petChatterTimer) {
            clearInterval(this._petChatterTimer);
            this._petChatterTimer = null;
        }
    },

    async onPetTap(e, floorIdx, instanceId, isVisiting = false) {
        if (e) e.stopPropagation();
        const petInfo = isVisiting
            ? PetInventory.getByInstanceId(instanceId, this.visitingFriend?.ownedPets || null, this.visitingFriend?.decor || {})
            : PetInventory.getByInstanceId(instanceId);
        if (!petInfo) return;
        const isFed = PetInventory.isFed(petInfo);
        if (isVisiting) {
            SoundFX.playPetChirp();
            this.showPetBubble(
                floorIdx,
                isFed ? `${petInfo.displayName}: ${petInfo.displaySound}~ ❤️` : `${petInfo.displayName}: Đói bụng quá... 🍖❓`,
                false,
                true,
                2500
            );
            return;
        }
        SoundFX.playPetChirp();
        this.openPetFeedModal(instanceId);
    },

    async stealVisitedFriend(slotId = null) {
        if (!this.visitingFriend || !window.CloudSync) return;
        const now = Date.now() / 1000;
        const slots = this.visitingFriend.garden_slots || [];
        let target = slotId
            ? slots.find(s => Number(s.id) === Number(slotId))
            : slots.find(s => s.plant_code && !s.stolen_once && now >= (s.planted_at || 0) + (s.grow_duration || 0));
        if (!target) {
            this.toast('Vườn bạn hiện không có hoa chín nào có thể hái trộm!', 'info');
            return;
        }
        try {
            const res = await CloudSync.stealFriendCrop(
                this.visitingFriend.gardenId,
                target.id,
                this.state?.user?.display_name,
                (code) => this.getItemName('crop', code)
            );
            this.updateVisitBanner();
            if (res.caught) {
                if (res.blockedByPet) {
                    SoundFX.playPetBark();
                    const shout = `${res.petName} kêu vang: ${(res.petSound || 'Gâu gâu').toUpperCase()}! Đứng lại kẻ trộm!`;
                    this.showPetBubble(res.floorIndex, `🚨 ${shout}`, true);
                    this.spawnFloatText(target.id, `🛡️ ${res.petName} đuổi trộm!`);
                    this.toast(`🛡️ ${shout}`, 'error');
                    return;
                }
                SoundFX.playCaught();
                this.spawnFloatText(target.id, '🚨 Bị phát hiện!');
                this.toast(`🚨 Ôi không! Bị Tượng Thiên Thần / Chậu Quý phát hiện khi định hái ${res.plantName}!`, 'error');
                return;
            }
            // Instant single-slot DOM update (0ms lag!)
            target.stolen_once = 1;
            this.patchSlotDOM(target, true);
            SoundFX.playSteal();
            this.spawnFloatText(target.id, `🖐️ +1 ${res.plantName} & +15 EXP!`);
            this.spawnFlyToHUD(target.id, 'assets/ui/icon_exp.png?v=202612301516', 'hud-exp-pill');
            this.toast(`😈 Hái trộm thành công +1 ${res.plantName} vào Kho & +15 EXP!`);
            API.post('/api/friends/steal-reward', { plant_code: res.plantCode, exp: res.exp }).then(rew => {
                if (rew?.state) {
                    this.state = rew.state;
                    this.renderHUD();
                    CloudSync.schedulePush(this.state);
                }
            }).catch(err => console.warn('steal-reward err:', err));
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async helpWaterVisitedFriend(slotId = null) {
        if (!this.visitingFriend || !window.CloudSync) return;
        const now = Date.now() / 1000;
        const slots = this.visitingFriend.garden_slots || [];
        let target = slotId ? slots.find(s => Number(s.id) === Number(slotId)) : slots.find(s => s.plant_code && now < (s.planted_at || 0) + (s.grow_duration || 0));
        if (!target) {
            this.toast('Vườn bạn hiện không có cây nào đang lớn để tưới hộ!', 'info');
            return;
        }
        try {
            const res = await CloudSync.helpWaterFriendSlot(this.visitingFriend.gardenId, target.id, this.state?.user?.display_name);
            target.watered = 1;
            if (res.newDur) target.grow_duration = res.newDur;
            this.patchSlotDOM(target, true);
            this.updateVisitBanner();
            SoundFX.playWater();
            this.spawnWaterSplash(target.id);
            this.spawnFloatText(target.id, '💧 -15% giờ • +20🪙');
            this.spawnFlyToHUD(target.id, 'assets/ui/icon_gold.png?v=202612301516', 'hud-gold-pill');
            this.spawnFlyToHUD(target.id, 'assets/ui/icon_exp.png?v=202612301516', 'hud-exp-pill');
            this.toast(`💧 Đã tưới nước hộ ${this.visitingFriend.owner.display_name}! Nhận +20🪙 & +10 EXP!`);
            API.post('/api/friends/coop-reward', { gold: res.gold, exp: res.exp, drop_stone: false }).then(rew => {
                if (rew?.state) {
                    this.state = rew.state;
                    this.renderHUD();
                    CloudSync.schedulePush(this.state);
                }
            }).catch(err => console.warn('coop-reward err:', err));
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    async helpBugVisitedFriend(slotId = null) {
        if (!this.visitingFriend || !window.CloudSync) return;
        const slots = this.visitingFriend.garden_slots || [];
        let target = slotId ? slots.find(s => Number(s.id) === Number(slotId)) : slots.find(s => s.has_bug);
        if (!target || !target.has_bug) {
            this.toast('Vườn bạn hiện chưa có sâu/bọ nào để bắt hộ!', 'info');
            return;
        }
        try {
            const res = await CloudSync.helpCatchFriendBug(this.visitingFriend.gardenId, target.id, this.state?.user?.display_name);
            target.has_bug = 0;
            target.bug_type = null;
            this.patchSlotDOM(target, true);
            this.updateVisitBanner();
            SoundFX.playHarvest();
            this.spawnFloatText(target.id, res.dropStone ? '🥅 +30🪙 & +1 Đá Sao!' : '🥅 +30🪙 & +15 EXP!');
            this.spawnFlyToHUD(target.id, 'assets/ui/icon_gold.png?v=202612301516', 'hud-gold-pill');
            this.spawnFlyToHUD(target.id, 'assets/ui/icon_exp.png?v=202612301516', 'hud-exp-pill');
            this.toast(`🥅 Bắt sâu hộ thành công! Nhận +30🪙, +15 EXP${res.dropStone ? ' & +1 Đá Sao!' : '!'}`);
            API.post('/api/friends/coop-reward', { gold: res.gold, exp: res.exp, drop_stone: res.dropStone }).then(rew => {
                if (rew?.state) {
                    this.state = rew.state;
                    this.renderHUD();
                    CloudSync.schedulePush(this.state);
                }
            }).catch(err => console.warn('coop-reward err:', err));
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
        }
    },

    leaveFriendGarden() {
        if (window.CloudSync) CloudSync.stopFriendListener();
        this.visitingFriend = null;
        document.getElementById('visit-banner').classList.add('hidden');
        document.getElementById('bottom-dock')?.classList.remove('hidden');
        this.onBlindBagsUpdate(this.pendingBlindBags || []);
        this.renderGarden();
    },

    isDailyAvailableToday() {
        if (this.attendance && window.CloudSync) {
            const vp = CloudSync.getVietnamDateParts();
            if (this.attendance.currentMonth === vp.monthStr) {
                return !this.attendance.checkedDays.includes(vp.day) && this.attendance.lastCheckedDate !== vp.dateStr;
            }
        }
        return Boolean(this.state?.user?.daily_available);
    },

    onAttendanceUpdate(att) {
        this.attendance = att;
        const avail = this.isDailyAvailableToday();
        const bd = document.getElementById('badge-daily');
        if (bd) bd.classList.toggle('hidden', !avail);
        if (this.activeModal === 'daily') {
            this.renderModalContent();
        }
    },

    buildDailyHTML() {
        const u = this.state.user;
        const cfg = this.state.config;
        const vp = window.CloudSync
            ? CloudSync.getVietnamDateParts()
            : { year: new Date().getFullYear(), month: new Date().getMonth() + 1, day: new Date().getDate(), monthStr: '', monthDisplay: `${String(new Date().getMonth() + 1).padStart(2, '0')}/${new Date().getFullYear()}`, dateStr: '', daysInMonth: 30, firstWeekdayMon0: 0 };
        const att = (this.attendance && this.attendance.currentMonth === vp.monthStr)
            ? this.attendance
            : { currentMonth: vp.monthStr, checkedDays: [], claimed26Bonus: false, lastCheckedDate: '' };

        const checkedSet = new Set(att.checkedDays || []);
        const workDays = checkedSet.size;
        const pct26 = Math.min(100, Math.round((workDays / 26) * 100));
        const avail = this.isDailyAvailableToday();
        const nextGold = Number(cfg.daily_gold_reward || 350) + Math.min((u.daily_streak || 0) + 1, 7) * 50;
        const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

        let cellsHtml = '';
        for (let b = 0; b < vp.firstWeekdayMon0; b++) {
            cellsHtml += `<div class="cal-cell cal-empty"></div>`;
        }
        for (let d = 1; d <= vp.daysInMonth; d++) {
            const isChecked = checkedSet.has(d);
            const isToday = d === vp.day;
            const isMissed = d < vp.day && !isChecked;
            const isFuture = d > vp.day;
            const cls = [
                'cal-cell',
                isChecked ? 'cal-checked' : '',
                isToday && !isChecked ? 'cal-today-pending' : '',
                isToday && isChecked ? 'cal-today-done' : '',
                isMissed ? 'cal-missed' : '',
                isFuture ? 'cal-future' : ''
            ].filter(Boolean).join(' ');
            cellsHtml += `
            <div class="${cls}" title="Ngày ${d}/${vp.monthDisplay}${isChecked ? ' (Đã điểm danh)' : (isToday ? ' (Hôm nay)' : '')}">
                <span class="cal-day-num">${d}</span>
                ${isChecked ? `<span class="cal-stamp" aria-label="Đã điểm danh">✓</span>` : ''}
                ${isToday && !isChecked ? `<span class="cal-today-dot">★</span>` : ''}
            </div>`;
        }

        return `
        <div class="attendance-wrap">
            <div class="attendance-banner">
                <div class="att-month-title">🗓️ LỊCH ĐIỂM DANH THÁNG ${vp.monthDisplay}</div>
                <div class="att-workday-pill">Số ngày công tháng này: <strong>${workDays} / 26 ngày</strong></div>
            </div>

            <div class="att-milestone-box ${att.claimed26Bonus ? 'achieved' : ''}">
                <div class="att-ms-left">
                    <div class="att-ms-label">
                        ${att.claimed26Bonus
                            ? '🎉 Đã đạt mốc 26 ngày công! Đã gửi 1 Túi Mù vào Hộp Thư!'
                            : `🎁 Đạt 26 ngày công nhận ngay <strong>1 Túi Mù</strong>! (Còn ${Math.max(0, 26 - workDays)} ngày)`}
                    </div>
                    <div class="att-ms-bar">
                        <div class="att-ms-fill" style="width:${pct26}%"></div>
                        <span class="att-ms-text">${workDays} / 26</span>
                    </div>
                </div>
                <div class="att-ms-bag">
                    <img src="assets/ui/blind_bag.png?v=202612301516" alt="Túi Mù" class="att-ms-bag-img" draggable="false" />
                    <span class="att-ms-bag-tag">${att.claimed26Bonus ? '✓ Đã nhận' : 'Mốc 26'}</span>
                </div>
            </div>

            <div class="cal-sheet">
                <div class="cal-weekdays">
                    ${weekdays.map(w => `<div class="cal-wk ${w === 'CN' ? 'wk-sun' : ''}">${w}</div>`).join('')}
                </div>
                <div class="cal-grid">
                    ${cellsHtml}
                </div>
            </div>

            <div class="att-footer">
                <div class="att-today-reward">
                    Quà hôm nay: <strong><img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />+${nextGold}</strong> • <strong>💎 +${cfg.daily_diamond_reward || 5}</strong> • <strong>🧪 +2 Phân Bón</strong>
                </div>
                <button id="btn-claim-daily" class="btn-glossy ${avail ? 'btn-green' : 'btn-gray'} btn-lg" ${avail ? '' : 'disabled'} onclick="Game.claimDaily()">
                    ${avail ? '📅 Điểm Danh Hôm Nay' : '✅ Đã điểm danh hôm nay'}
                </button>
            </div>
        </div>`;
    },

    async claimDaily() {
        if (this._claimingDaily) return;
        this._claimingDaily = true;
        const btn = document.getElementById('btn-claim-daily');
        if (btn) btn.disabled = true;
        try {
            // 1. Authoritative Firebase check-in FIRST (prevents double check-in between iPhone & PC!)
            let milestone26 = false;
            if (window.CloudSync && CloudSync.ready && CloudSync.gardenId) {
                const cloudRes = await CloudSync.checkInToday(CloudSync.gardenId);
                this.attendance = cloudRes.attendance;
                milestone26 = Boolean(cloudRes.milestone26Awarded);
            }

            // 2. Credit daily gold / diamonds / fertilizer locally (tolerate if local date was already marked on another test)
            let msg = '📅 Điểm danh hôm nay thành công!';
            try {
                const res = await API.post('/api/daily/claim', {});
                if (res?.state) this.applyState(res.state);
                if (res?.message) msg = res.message;
            } catch (localDailyErr) {
                // If local SQLite/localStorage already had today's date (e.g. different account on same machine), still grant via mailbox/claim or refresh
                const u = this.state?.user;
                const cfg = this.state?.config || {};
                const goldBonus = Number(cfg.daily_gold_reward || 350) + Math.min((u?.daily_streak || 0) + 1, 7) * 50;
                const diaBonus = Number(cfg.daily_diamond_reward || 5);
                await API.post('/api/mailbox/claim', { item_type: 'currency', item_code: 'gold', quantity: goldBonus });
                const r2 = await API.post('/api/mailbox/claim', { item_type: 'currency', item_code: 'diamonds', quantity: diaBonus });
                if (r2?.state) this.applyState(r2.state);
                msg = `📅 Điểm danh thành công! +${goldBonus} Vàng & +${diaBonus} Kim Cương!`;
            }

            if (window.CloudSync && this.state) await CloudSync.pushNow(this.state);
            SoundFX.playLevelUp();
            this.onAttendanceUpdate(this.attendance);
            this.toast(msg);
            if (milestone26) {
                SoundFX.playFanfare();
                this.toast('🎉 Chúc mừng bạn đạt 26 ngày công! Hãy vào Hộp Thư để nhận 1 Túi Mù!', 'info');
            }
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
            if (window.CloudSync && CloudSync.gardenId) {
                CloudSync.fetchAttendance(CloudSync.gardenId).then(a => this.onAttendanceUpdate(a));
            }
        } finally {
            this._claimingDaily = false;
        }
    },

    buildQuestsHTML() {
        return (this.state.daily_quests || []).map(q => {
            const done = q.progress >= q.target;
            return `
            <div class="order-card" style="padding:12px 14px;">
                <div class="order-head">
                    <div>
                        <div class="item-card-title">${q.title}</div>
                        <div class="item-card-sub">Tiến độ: <strong>${q.progress} / ${q.target}</strong> • Thưởng: <img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${q.reward_gold} & 💎${q.reward_diamonds}</div>
                    </div>
                    <button class="btn-glossy ${q.claimed ? 'btn-gray' : (done ? 'btn-green' : 'btn-gray')} btn-sm"
                            ${(!done || q.claimed) ? 'disabled' : ''} onclick="Game.claimQuest(${q.id})">
                        ${q.claimed ? '✅ Đã Nhận' : (done ? '🎁 Nhận Thưởng' : 'Đang Làm')}
                    </button>
                </div>
            </div>`;
        }).join('');
    },

    async claimQuest(id) {
        try {
            const res = await API.post('/api/quests/claim', { quest_id: id });
            SoundFX.playCoin();
            this.applyState(res.state);
            this.toast(res.message);
        } catch (e) { SoundFX.playError(); this.toast(e.message, 'error'); }
    },

    _diamondIconSVG(size = 34) {
        return `<svg viewBox="0 0 64 64" width="${size}" height="${size}" class="wheel-svg-icon" aria-hidden="true">
            <defs>
                <linearGradient id="wdiaTop" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stop-color="#e0f2fe"/><stop offset="50%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0284c7"/>
                </linearGradient>
                <linearGradient id="wdiaBot" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#7dd3fc"/><stop offset="100%" stop-color="#0369a1"/>
                </linearGradient>
            </defs>
            <polygon points="14,10 50,10 60,26 32,58 4,26" fill="url(#wdiaBot)" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
            <polygon points="14,10 50,10 60,26 4,26" fill="url(#wdiaTop)"/>
            <polygon points="22,10 42,10 46,26 18,26" fill="#e0f2fe" opacity="0.65"/>
            <polygon points="18,26 46,26 32,58" fill="#38bdf8" opacity="0.55"/>
            <circle cx="22" cy="18" r="3" fill="#fff"/>
        </svg>`;
    },

    buildWheelHTML() {
        const cost = this.state.config.wheel_spin_cost_gold || 200;
        const rerollCost = this.state.config.wheel_reroll_cost_gold || 1000;
        const slot8Code = this.state.user.wheel_pot_code || 'cloud_blue';
        const slot8Pot = this.getPot(slot8Code) || { code: slot8Code, name: 'Chậu Quý Hiếm' };
        const potAsset = Sprites.getPotSpriteAsset(slot8Pot);
        const potDir = potAsset.dir || 'sprites';
        const potImgUrl = `assets/${potDir}/${potAsset.src}?v=202612301516`;
        const potFilter = potAsset.filter ? `filter:${potAsset.filter};` : '';

        const slices = [
            { qty: 'x150', title: '150 Vàng', icon: `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="wheel-item-img" draggable="false" />`, c1: '#fef08a', c2: '#f59e0b' },
            { qty: 'x450', title: '450 Vàng', icon: `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="wheel-item-img" draggable="false" />`, c1: '#fdba74', c2: '#ea580c' },
            { qty: 'x900', title: '900 Vàng Lớn', icon: `<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="wheel-item-img" draggable="false" />`, c1: '#fca5a5', c2: '#e11d48' },
            { qty: 'x4', title: '4 Kim Cương', icon: this._diamondIconSVG(34), c1: '#7dd3fc', c2: '#0284c7' },
            { qty: 'x10', title: '10 Kim Cương VIP', icon: this._diamondIconSVG(34), c1: '#c4b5fd', c2: '#7c3aed' },
            { qty: 'x3', title: '3 Phân Bón Thần Kỳ', icon: `<img src="assets/ui/item_magic_dust.png?v=202612301516" alt="Phân Bón" class="wheel-item-img" draggable="false" />`, c1: '#86efac', c2: '#16a34a' },
            { qty: 'x2', title: '2 Đá Sao Nâng Cấp', icon: `<img src="assets/ui/item_star_stone.png?v=202612301516" alt="Đá Nâng Cấp" class="wheel-item-img" draggable="false" />`, c1: '#f9a8d4', c2: '#db2777' },
            { qty: '★ VIP', title: slot8Pot.name, special: true, icon: `<img src="${potImgUrl}" alt="${slot8Pot.name}" class="wheel-item-img wheel-pot-img" style="${potFilter}" draggable="false" />`, c1: '#fffbeb', c2: '#d97706' },
        ];

        // Build exact 8 SVG pie wedges (0deg = 12 o'clock, clockwise 45deg each)
        const svgDefs = slices.map((s, i) => s.special
            ? `<radialGradient id="wgrad7" cx="50%" cy="50%" r="75%">
                   <stop offset="0%" stop-color="#ffffff"/>
                   <stop offset="35%" stop-color="#fef08a"/>
                   <stop offset="72%" stop-color="#f59e0b"/>
                   <stop offset="100%" stop-color="#b45309"/>
               </radialGradient>`
            : `<radialGradient id="wgrad${i}" cx="50%" cy="50%" r="85%">
                   <stop offset="0%" stop-color="${s.c1}"/>
                   <stop offset="100%" stop-color="${s.c2}"/>
               </radialGradient>`
        ).join('');

        const svgWedges = slices.map((s, i) => {
            const a0 = (i * 45 - 90) * Math.PI / 180;
            const a1 = ((i + 1) * 45 - 90) * Math.PI / 180;
            const r = 98;
            const x1 = (Math.cos(a0) * r).toFixed(2);
            const y1 = (Math.sin(a0) * r).toFixed(2);
            const x2 = (Math.cos(a1) * r).toFixed(2);
            const y2 = (Math.sin(a1) * r).toFixed(2);
            return `<path d="M0,0 L${x1},${y1} A${r},${r} 0 0,1 ${x2},${y2} Z" fill="url(#wgrad${i})" stroke="#fff7ed" stroke-width="${s.special ? '2.4' : '1.4'}"/>`;
        }).join('');

        // Extra golden rays & sparkles inside Slot 8 (315deg..360deg -> -135deg..-90deg in SVG coords)
        const slot8Sparkles = `
            <g class="wheel-slot8-aura" aria-hidden="true">
                <line x1="0" y1="0" x2="-38" y2="-90" stroke="#fffbeb" stroke-width="2" opacity="0.65"/>
                <line x1="0" y1="0" x2="-18" y2="-96" stroke="#fef08a" stroke-width="1.5" opacity="0.55"/>
                <line x1="0" y1="0" x2="-58" y2="-78" stroke="#fef08a" stroke-width="1.5" opacity="0.55"/>
                <text x="-54" y="-66" font-size="9" fill="#ffffff" opacity="0.95">✦</text>
                <text x="-18" y="-82" font-size="8" fill="#fffbeb" opacity="0.9">✦</text>
            </g>`;

        // 16 festive rim bulbs
        const bulbs = Array.from({ length: 16 }, (_, i) => {
            const deg = i * 22.5;
            return `<span class="wheel-bulb ${i % 2 === 0 ? 'b-even' : 'b-odd'}" style="transform:translate(-50%,-50%) rotate(${deg}deg) translateY(calc(var(--wheel-size) * -0.478));"></span>`;
        }).join('');

        const sliceItems = slices.map((s, i) => `
            <div class="wheel-slice-item ${s.special ? 'wheel-slice-special' : ''}" ${s.special ? 'id="wheel-slot8-item"' : ''}
                 style="transform:translate(-50%,-100%) rotate(${i * 45 + 22.5}deg);" title="${s.title}">
                <div class="wheel-item-inner">
                    ${s.icon}
                    <span class="wheel-item-qty ${s.special ? 'qty-vip' : ''}">${s.qty}</span>
                </div>
            </div>`).join('');

        const canReroll = this.state.user.gold >= rerollCost;
        return `
        <div class="wheel-wrap">
            <div class="wheel-stage">
                <div class="wheel-pointer" aria-hidden="true">
                    <svg viewBox="0 0 44 52" width="42" height="48">
                        <defs>
                            <linearGradient id="wPtrGold" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stop-color="#fef08a"/>
                                <stop offset="45%" stop-color="#f59e0b"/>
                                <stop offset="100%" stop-color="#b91c1c"/>
                            </linearGradient>
                        </defs>
                        <path d="M22,50 L5,16 A17,17 0 1,1 39,16 Z" fill="url(#wPtrGold)" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
                        <circle cx="22" cy="17" r="6.5" fill="#fffbeb" stroke="#b45309" stroke-width="2"/>
                    </svg>
                </div>
                <div class="wheel-outer-rim">
                    <div class="wheel-bulbs">${bulbs}</div>
                    <div id="wheel-disc" class="wheel-disc" style="transform:rotate(${this.wheelAngle}deg)">
                        <svg viewBox="-100 -100 200 200" class="wheel-svg" aria-hidden="true">
                            <defs>${svgDefs}</defs>
                            ${svgWedges}
                            ${slot8Sparkles}
                        </svg>
                        <div class="wheel-items-layer">${sliceItems}</div>
                    </div>
                    <button type="button" class="wheel-hub" onclick="Game.spinWheel()" title="Bấm để quay!">
                        <span>★</span>
                    </button>
                </div>
            </div>

            <div class="wheel-jackpot-pill" id="wheel-jackpot-pill">
                <span class="wj-tag">🌟 GIẢI ĐẶC BIỆT Ô 8</span>
                <img src="${potImgUrl}" alt="${slot8Pot.name}" class="wj-pot-img" style="${potFilter}" draggable="false" />
                <strong class="wj-pot-name">${slot8Pot.name}</strong>
            </div>

            <div class="wheel-actions-row">
                <button id="btn-spin-wheel" class="btn-glossy btn-green" onclick="Game.spinWheel()">
                    🎡 Quay Ngay (<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${cost.toLocaleString('vi-VN')})
                </button>
                <button id="btn-reroll-wheel" class="btn-glossy btn-gold" onclick="Game.rerollWheelPot()" ${canReroll ? '' : 'title="Không đủ 1.000 Vàng"'}>
                    🔄 Đổi Chậu Ô 8 (<img src="assets/ui/icon_gold.png?v=202612301516" alt="Vàng" class="gold-icon" />${rerollCost.toLocaleString('vi-VN')})
                </button>
            </div>
        </div>`;
    },

    async rerollWheelPot() {
        if (this.spinning || this._rerollingWheel) return;
        this._rerollingWheel = true;
        try {
            const res = await API.post('/api/wheel/reroll', {});
            SoundFX.playCoin();
            const slot8El = document.getElementById('wheel-slot8-item');
            const pillEl = document.getElementById('wheel-jackpot-pill');
            if (slot8El) {
                slot8El.classList.remove('rerolling');
                void slot8El.offsetWidth;
                slot8El.classList.add('rerolling');
            }
            if (pillEl) {
                pillEl.classList.remove('rerolling');
                void pillEl.offsetWidth;
                pillEl.classList.add('rerolling');
            }
            setTimeout(() => {
                this.applyState(res.state);
                SoundFX.playFanfare();
                this.toast(res.message);
                this._rerollingWheel = false;
            }, 320);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
            this._rerollingWheel = false;
        }
    },

    async spinWheel() {
        if (this.spinning || this._rerollingWheel) return;
        this.spinning = true;
        try {
            const res = await API.post('/api/wheel/spin', {});
            SoundFX.playClick();
            const segAngle = 360 / 8;
            const targetOffset = 360 - (res.prize_index * segAngle + segAngle / 2);
            this.wheelAngle += 1440 + ((targetOffset - (this.wheelAngle % 360) + 360) % 360);
            const disc = document.getElementById('wheel-disc');
            if (disc) disc.style.transform = `rotate(${this.wheelAngle}deg)`;
            setTimeout(() => {
                SoundFX.playLevelUp();
                this.applyState(res.state);
                this.toast(res.message);
                this.spinning = false;
            }, 3300);
        } catch (e) {
            SoundFX.playError();
            this.toast(e.message, 'error');
            this.spinning = false;
        }
    }
};

// ================= DAY/NIGHT CYCLE (UTC+7 VN) & 6 GPU WEATHER MODES =================
const WeatherSystem = {
    mode: 'auto', // auto | day | night | rain | wind | storm | thunder | snow
    activeWeather: 'sunny',
    isNight: false,
    _thunderTimer: null,
    _autoTimer: null,
    _bound: false,

    init() {
        const saved = localStorage.getItem('kvtm_weather_mode') || 'auto';
        this.mode = saved;
        if (!this._bound) {
            this._bound = true;
            document.addEventListener('click', (e) => {
                const menu = document.getElementById('weather-menu');
                const btn = document.getElementById('btn-weather-toggle');
                if (!menu || menu.classList.contains('hidden')) return;
                if (menu.contains(e.target) || (btn && btn.contains(e.target))) return;
                menu.classList.add('hidden');
            });
        }
        this.apply(false);
        clearInterval(this._autoTimer);
        this._autoTimer = setInterval(() => {
            if (this.mode === 'auto' && !document.hidden) this.apply(false);
        }, 240000);
    },

    getVietnamHour() {
        const now = new Date();
        const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
        const vn = new Date(utcMs + 7 * 3600000);
        return vn.getHours() + vn.getMinutes() / 60;
    },

    hasRainGrowthBuff() {
        return ['rain', 'storm', 'thunder'].includes(this.activeWeather);
    },

    toggleMenu(e) {
        if (e) e.stopPropagation();
        const menu = document.getElementById('weather-menu');
        if (!menu) return;
        menu.classList.toggle('hidden');
        SoundFX.playClick();
    },

    setMode(nextMode) {
        this.mode = nextMode || 'auto';
        localStorage.setItem('kvtm_weather_mode', this.mode);
        document.getElementById('weather-menu')?.classList.add('hidden');
        SoundFX.playClick();
        this.apply(true);
        const labels = {
            auto: '✨ Đã bật Thời Tiết Tự Động theo giờ Việt Nam!',
            day: '☀️ Chuyển sang Ban Ngày • Nắng Đẹp!',
            night: '🌙 Chuyển sang Ban Đêm Đầy Sao lung linh!',
            rain: '🌧️ Trời đang Mưa Nhẹ (+5% tốc độ cây lớn)!',
            wind: '🍃 Gió Mát thổi qua làm hoa lá đung đưa!',
            storm: '⛈️ Bão Lớn đang tới (+5% tốc độ cây lớn)!',
            thunder: '⚡ Giông Sấm Sét rền vang (+5% tốc độ cây lớn)!',
            snow: '❄️ Tuyết Rơi phủ trắng không khí cổ tích!'
        };
        if (window.Game) Game.toast(labels[this.mode] || labels.auto, 'info');
    },

    apply(triggerImmediateThunder = false) {
        const vnHour = this.getVietnamHour();
        const autoIsNight = (vnHour >= 17.5 || vnHour < 6.0);
        let night = autoIsNight;
        let weather = 'sunny';

        if (this.mode === 'auto') {
            night = autoIsNight;
            // Random across ALL 6 weather modes (Sunny, Wind, Rain, Storm, Thunder, Snow), refreshing every 4 minutes!
            const pool = ['sunny', 'sunny', 'sunny', 'wind', 'wind', 'rain', 'rain', 'storm', 'thunder', 'snow'];
            weather = pool[Math.floor(Math.random() * pool.length)];
        } else if (this.mode === 'day') {
            night = false; weather = 'sunny';
        } else if (this.mode === 'night') {
            night = true; weather = 'sunny';
        } else if (this.mode === 'rain') {
            night = false; weather = 'rain';
        } else if (this.mode === 'wind') {
            night = false; weather = 'wind';
        } else if (this.mode === 'storm') {
            night = false; weather = 'storm';
        } else if (this.mode === 'thunder') {
            night = true; weather = 'thunder';
        } else if (this.mode === 'snow') {
            night = autoIsNight; weather = 'snow';
        }

        this.isNight = night;
        this.activeWeather = weather;

        const b = document.body;
        b.classList.toggle('sky-night', night);
        b.classList.remove('weather-sunny', 'weather-rain', 'weather-wind', 'weather-storm', 'weather-thunder', 'weather-snow');
        b.classList.add(`weather-${weather}`);

        const icons = { sunny: night ? '🌙' : '☀️', rain: '🌧️', wind: '🍃', storm: '⛈️', thunder: '⚡', snow: '❄️' };
        const btn = document.getElementById('btn-weather-toggle');
        if (btn) btn.textContent = icons[weather] || '☀️';
        document.querySelectorAll('.weather-opt[data-wmode]').forEach(el => {
            el.classList.toggle('active', el.dataset.wmode === this.mode);
        });

        this.renderParticles(weather);
        this.setupThunderLoop(weather === 'thunder', triggerImmediateThunder);
        if (window.SoundFX && typeof SoundFX.setDayNight === 'function') {
            SoundFX.setDayNight(night);
        }
    },

    renderParticles(weather) {
        const layer = document.getElementById('weather-layer');
        if (!layer) return;
        layer.innerHTML = '';
        if (weather === 'sunny') return;
        const isMobile = window.innerWidth <= 768;
        const frag = document.createDocumentFragment();

        if (weather === 'rain' || weather === 'storm' || weather === 'thunder') {
            const count = isMobile ? 18 : 26;
            const fast = (weather === 'storm' || weather === 'thunder');
            for (let i = 0; i < count; i++) {
                const d = document.createElement('span');
                d.className = 'w-raindrop';
                d.style.left = `${(i * 4.1 + (i % 3) * 1.7) % 106}%`;
                d.style.animationDuration = `${(fast ? 0.55 : 0.85) + (i % 5) * 0.08}s`;
                d.style.animationDelay = `${-((i * 0.17) % 1.2).toFixed(2)}s`;
                frag.appendChild(d);
            }
        } else if (weather === 'snow') {
            const count = isMobile ? 16 : 24;
            for (let i = 0; i < count; i++) {
                const s = document.createElement('span');
                s.className = 'w-snowflake';
                const sz = 5 + (i % 5) * 1.4;
                s.style.width = `${sz}px`;
                s.style.height = `${sz}px`;
                s.style.left = `${(i * 4.3 + 2) % 100}%`;
                s.style.animationDuration = `${5.2 + (i % 6) * 0.9}s`;
                s.style.animationDelay = `${-((i * 0.55) % 6).toFixed(2)}s`;
                frag.appendChild(s);
            }
        } else if (weather === 'wind') {
            const count = isMobile ? 8 : 12;
            const icons = ['🍃', '🌸', '🍃', '🌼'];
            for (let i = 0; i < count; i++) {
                const l = document.createElement('span');
                l.className = 'w-leaf';
                l.textContent = icons[i % icons.length];
                l.style.top = `${8 + (i * 7.5) % 72}%`;
                l.style.animationDuration = `${4.2 + (i % 4) * 0.85}s`;
                l.style.animationDelay = `${-((i * 0.6) % 4.5).toFixed(2)}s`;
                frag.appendChild(l);
            }
        }
        layer.appendChild(frag);
    },

    setupThunderLoop(active, strikeNow = false) {
        clearTimeout(this._thunderTimer);
        if (!active) return;
        const scheduleNext = () => {
            this._thunderTimer = setTimeout(() => {
                if (this.activeWeather !== 'thunder') return;
                if (!document.hidden && !document.body.classList.contains('game-paused')) {
                    this.triggerLightningStrike();
                }
                scheduleNext();
            }, 6500 + Math.random() * 4500);
        };
        if (strikeNow) {
            setTimeout(() => this.triggerLightningStrike(), 220);
        }
        scheduleNext();
    },

    triggerLightningStrike() {
        const layer = document.getElementById('lightning-layer');
        const flash = document.getElementById('lightning-flash');
        if (!layer) return;
        const leftPct = 14 + Math.random() * 68;
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 120 320');
        svg.setAttribute('class', 'lightning-bolt-svg');
        svg.style.left = `${leftPct}%`;
        svg.innerHTML = `
            <polyline points="62,0 44,78 66,86 34,176 58,184 22,298" fill="none" stroke="#fef08a" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>
            <polyline points="62,0 44,78 66,86 34,176 58,184 22,298" fill="none" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
            <polyline points="56,112 88,158 76,164 102,212" fill="none" stroke="#fef08a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>`;
        layer.appendChild(svg);
        const rm = () => { if (svg.parentNode) svg.remove(); };
        svg.addEventListener('animationend', rm, { once: true });
        setTimeout(rm, 600);

        if (flash) {
            flash.classList.remove('active');
            void flash.offsetWidth;
            flash.classList.add('active');
            setTimeout(() => flash.classList.remove('active'), 200);
        }
        if (window.SoundFX) SoundFX.playThunder();
    }
};
window.WeatherSystem = WeatherSystem;

window.addEventListener('DOMContentLoaded', () => Game.init());
