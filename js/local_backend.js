// 100% Client-Side localStorage Game Engine for GitHub Pages (mirrors server.py REST API)
const LocalBackend = {
    STORAGE_KEY: 'kvtm_static_db_v1',
    NPCS: [
        ['Cô Bé Quàng Khăn Đỏ', 'red_riding'],
        ['Bạch Tuyết', 'snow_white'],
        ['Chú Sói Xám', 'wolf'],
        ['Cú Đưa Thư', 'owl'],
        ['Bà Tiên Mây', 'fairy'],
    ],
    BUG_TYPES: ['caterpillar', 'beetle'],
    QUESTS: [
        ['harvest_5', 'Thu hoạch 5 cây trồng', 5, 220, 1],
        ['bug_2', 'Bắt 2 sâu/bọ trên vườn', 2, 180, 1],
        ['order_2', 'Hoàn thành 2 đơn hàng', 2, 300, 2],
        ['craft_1', 'Chế biến 1 sản phẩm máy', 1, 260, 2],
    ],

    now() { return Date.now() / 1000; },
    today() { return new Date().toISOString().slice(0, 10); },
    expNeeded(lvl, cfg = null) {
        const expPow = Number(cfg?.level_exp_exponent || 1.45);
        return Math.max(100, Math.round((100 * Math.pow(Math.max(1, lvl), expPow)) / 10) * 10);
    },
    floorUnlockReq(nextFloorNum, cfg = null) {
        const n = Math.max(3, Number(nextFloorNum));
        if (n <= 8) {
            const reqLvl = 1 + (n - 2) * Number(cfg?.floor_unlock_level_step || 2);
            const gold = Math.max(300, Number(cfg?.floor_unlock_base_gold || 600) + (n - 3) * Number(cfg?.floor_unlock_gold_step || 950));
            return { reqLvl, gold, stones: 0 };
        }
        const growthRate = Number(cfg?.floor_unlock_growth_rate || 1.35);
        const reqLvl = Math.max(1, n * 3);
        const rawGold = 2000 * Math.pow(growthRate, n - 1);
        const gold = rawGold >= 10000 ? Math.round(rawGold / 1000) * 1000 : Math.round(rawGold / 100) * 100;
        const stones = Math.min(20, Math.max(2, (n - 7) * 2));
        return { reqLvl, gold, stones };
    },

    loadDB() {
        try {
            const raw = localStorage.getItem(this.STORAGE_KEY);
            if (raw) {
                const db = JSON.parse(raw);
                // Auto-merge newly added catalog pots (e.g. 6 Star Pots) & balanced Zodiac stats into existing saves!
                const def = window.KVTM_DEFAULT_DATA;
                if (def && Array.isArray(def.pots) && Array.isArray(db.pots)) {
                    const existing = new Map(db.pots.map(p => [p.code, p]));
                    let dirty = false;
                    const needPriceNorm = !db._potsPriceNormV1;
                    for (const dp of def.pots) {
                        if (!existing.has(dp.code)) {
                            db.pots.push(JSON.parse(JSON.stringify(dp)));
                            dirty = true;
                        } else {
                            const ep = existing.get(dp.code);
                            if (dp.code.startsWith('zodiac_') || ['granite', 'agate', 'quartz', 'jade_emerald', 'diamond_pot'].includes(dp.code)) {
                                if (ep.speed_bonus !== dp.speed_bonus || ep.gold_bonus !== dp.gold_bonus || ep.exp_bonus !== dp.exp_bonus) {
                                    ep.speed_bonus = dp.speed_bonus;
                                    ep.gold_bonus = dp.gold_bonus;
                                    ep.exp_bonus = dp.exp_bonus;
                                    ep.description = dp.description;
                                    dirty = true;
                                }
                            }
                            // One-time standardized pot pricing migration (80..2000 Gold + Leo/Sagittarius Diamonds)
                            if (needPriceNorm) {
                                ep.price_gold = dp.price_gold;
                                ep.price_diamonds = dp.price_diamonds;
                                dirty = true;
                            }
                        }
                    }
                    if (needPriceNorm) {
                        db._potsPriceNormV1 = true;
                        dirty = true;
                    }
                    if (Array.isArray(def.plants) && Array.isArray(db.plants)) {
                        const exPl = new Map(db.plants.map(p => [p.code, p]));
                        for (const dp of def.plants) {
                            if (!exPl.has(dp.code)) {
                                db.plants.push(JSON.parse(JSON.stringify(dp)));
                                dirty = true;
                            }
                        }
                    }
                    if (Array.isArray(def.recipes) && Array.isArray(db.recipes)) {
                        const exR = new Map(db.recipes.map(r => [r.code, r]));
                        for (const dr of def.recipes) {
                            if (!exR.has(dr.code)) {
                                db.recipes.push(JSON.parse(JSON.stringify(dr)));
                                dirty = true;
                            }
                        }
                    }
                    if (dirty) this.saveDB(db);
                }
                return db;
            }
        } catch (e) {}
        const def = window.KVTM_DEFAULT_DATA || { config: {}, plants: [], pots: [], machines: [], recipes: [] };
        const db = {
            nextId: 100,
            config: JSON.parse(JSON.stringify(def.config)),
            plants: JSON.parse(JSON.stringify(def.plants)),
            pots: JSON.parse(JSON.stringify(def.pots)),
            machines: JSON.parse(JSON.stringify(def.machines)),
            recipes: JSON.parse(JSON.stringify(def.recipes)),
            users: [],
            sessions: {},
            garden_slots: [],
            inventory: [],
            user_machines: [],
            orders: [],
            market: [],
            daily_quests: [],
            friend_helps: [],
        };
        this._createUser(db, 'admin', 'Quản Trị Viên', 'admin123', 'admin', true);
        this._createUser(db, 'player', 'Jack Trên Mây', '123456', 'player', false);
        this._createUser(db, 'snowwhite', 'Bạch Tuyết', '123456', 'player', false);
        this.saveDB(db);
        return db;
    },

    saveDB(db) {
        try { localStorage.setItem(this.STORAGE_KEY, JSON.stringify(db)); } catch (e) {}
    },

    _id(db) { return ++db.nextId; },

    _addInv(db, uid, type, code, delta) {
        if (!delta) return;
        let row = db.inventory.find(i => i.user_id === uid && i.item_type === type && i.item_code === code);
        if (!row) {
            if (delta > 0) db.inventory.push({ user_id: uid, item_type: type, item_code: code, quantity: delta });
        } else {
            row.quantity += delta;
            if (row.quantity <= 0) db.inventory = db.inventory.filter(i => i !== row);
        }
    },

    _getInv(db, uid, type, code) {
        const r = db.inventory.find(i => i.user_id === uid && i.item_type === type && i.item_code === code);
        return r ? r.quantity : 0;
    },

    _warehouseUsed(db, uid) {
        return db.inventory
            .filter(i => i.user_id === uid && (i.item_type === 'crop' || i.item_type === 'product'))
            .reduce((s, i) => s + i.quantity, 0);
    },

    _createUser(db, username, displayName, password, role = 'player', boost = false) {
        const cfg = db.config;
        const uid = this._id(db);
        const now = this.now();
        const floors = boost ? 4 : Number(cfg.starting_floors || 2);
        const user = {
            id: uid,
            username: username.trim().toLowerCase(),
            display_name: displayName.trim() || username,
            password,
            role,
            is_banned: false,
            level: boost ? 8 : 1,
            exp: 0,
            gold: boost ? 50000 : Number(cfg.starting_gold || 1200),
            diamonds: boost ? 500 : Number(cfg.starting_diamonds || 35),
            reputation: 0,
            floors_unlocked: floors,
            warehouse_capacity: Number(cfg.warehouse_base_capacity || 60),
            last_daily_claim: '',
            daily_streak: 0,
            last_airship_at: 0,
            total_harvests: 0,
            total_bugs_caught: 0,
            total_orders_done: 0,
            total_crafts: 0,
            created_at: now,
        };
        db.users.push(user);

        const slotsPerFloor = Number(cfg.slots_per_floor || 6);
        const showcase = [
            ['terracotta', 'rose'],
            ['ceramic_red', 'daisy'],
            ['cloud_blue', 'sunflower'],
            ['fest_valentine', 'clover_gold'],
            ['elem_ice', 'snowdrop'],
            ['elem_fire', 'phoenix_flower'],
        ];
        for (let fl = 0; fl < floors; fl++) {
            for (let sl = 0; sl < slotsPerFloor; sl++) {
                let pot_code = null, plant_code = null, planted_at = null, grow_duration = null;
                if (fl === 0 && sl < (boost ? 6 : 4)) {
                    pot_code = boost ? showcase[sl][0] : 'terracotta';
                    if (sl < (boost ? 6 : 2)) {
                        plant_code = boost ? showcase[sl][1] : (sl === 0 ? 'rose' : 'daisy');
                        planted_at = now - 60;
                        grow_duration = 18;
                    }
                } else if (boost && fl === 1 && sl < 4) {
                    const f2 = [['zodiac_leo', 'strawberry'], ['crystal_prism', 'tulip'], ['jade_emerald', 'watermelon'], ['royal_gold', 'golden_lotus']];
                    pot_code = f2[sl][0];
                    plant_code = f2[sl][1];
                    planted_at = now - 60;
                    grow_duration = 20;
                }
                db.garden_slots.push({
                    id: this._id(db),
                    user_id: uid,
                    floor_index: fl,
                    slot_index: sl,
                    pot_code,
                    pot_level: 0,
                    plant_code,
                    planted_at,
                    grow_duration,
                    watered: 0,
                    has_bug: (boost && fl === 0 && sl === 1) ? 1 : 0,
                    bug_type: (boost && fl === 0 && sl === 1) ? 'caterpillar' : null,
                });
            }
        }

        const starter = [
            ['pot', 'terracotta', 2],
            ['special', 'fertilizer', 3],
            ['special', 'upgrade_stone', 6],
            ['special', 'lucky_charm', 2],
            ['crop', 'rose', 4],
            ['crop', 'daisy', 4],
        ];
        if (boost) {
            starter.push(
                ['pot', 'royal_gold', 2], ['pot', 'dragon_legend', 1], ['pot', 'elem_lightning', 1],
                ['pot', 'elem_fire', 1], ['pot', 'elem_ice', 1], ['pot', 'vip_mythic', 1],
                ['special', 'upgrade_stone', 25], ['crop', 'sunflower', 8], ['crop', 'apple', 8], ['crop', 'lavender', 6]
            );
            db.user_machines.push({ id: this._id(db), user_id: uid, machine_code: 'juice_bar', level: 1, crafting_recipe: null, craft_started_at: null, craft_duration: null });
            db.user_machines.push({ id: this._id(db), user_id: uid, machine_code: 'perfume_lab', level: 1, crafting_recipe: null, craft_started_at: null, craft_duration: null });
        }
        for (const [t, c, q] of starter) this._addInv(db, uid, t, c, q);
        return user;
    },

    _addExp(db, user, expGain) {
        const mult = Number(db.config.exp_multiplier || 1.0);
        const actual = Math.max(0, Math.round(expGain * mult));
        user.exp += actual;
        let leveled_up = false, bonus_gold = 0, bonus_diamonds = 0, bonus_warehouse = 0;
        while (user.exp >= this.expNeeded(user.level, db.config)) {
            user.exp -= this.expNeeded(user.level, db.config);
            user.level += 1;
            leveled_up = true;
            bonus_gold += 150 * user.level;
            bonus_diamonds += (user.level % 5 === 0 ? 5 : 2);
            if (user.level % 2 === 0) {
                user.warehouse_capacity = (user.warehouse_capacity || 60) + 5;
                bonus_warehouse += 5;
            }
        }
        user.gold += bonus_gold;
        user.diamonds += bonus_diamonds;
        return { exp_gained: actual, leveled_up, new_level: user.level, bonus_gold, bonus_diamonds, bonus_warehouse };
    },

    _ensureQuests(db, uid) {
        const td = this.today();
        for (const [code, title, target, rgold, rdia] of this.QUESTS) {
            if (!db.daily_quests.find(q => q.user_id === uid && q.quest_date === td && q.quest_code === code)) {
                db.daily_quests.push({ id: this._id(db), user_id: uid, quest_date: td, quest_code: code, title, target, progress: 0, reward_gold: rgold, reward_diamonds: rdia, claimed: 0 });
            }
        }
    },

    _incQuest(db, uid, code, amt = 1) {
        this._ensureQuests(db, uid);
        const q = db.daily_quests.find(x => x.user_id === uid && x.quest_date === this.today() && x.quest_code === code);
        if (q) q.progress = Math.min(q.target, q.progress + amt);
    },

    _ensureOrders(db, user) {
        const uid = user.id;
        const cur = db.orders.filter(o => o.user_id === uid && !o.is_airship);
        const availPlants = db.plants.filter(p => p.unlock_level <= Math.max(1, user.level));
        const ownedMach = new Set(db.user_machines.filter(m => m.user_id === uid).map(m => m.machine_code));
        const availRec = db.recipes.filter(r => ownedMach.has(r.machine_code));
        const pool = [
            ...availPlants.map(p => ({ type: 'crop', code: p.code, price: p.sell_price })),
            ...availRec.map(r => ({ type: 'product', code: r.code, price: r.sell_price })),
        ];
        if (!pool.length) return;
        for (let i = cur.length; i < 3; i++) {
            const [npc_name, npc_avatar] = this.NPCS[Math.floor(Math.random() * this.NPCS.length)];
            const count = 1 + Math.floor(Math.random() * Math.min(3, pool.length));
            const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, count);
            let base = 0;
            const items = shuffled.map(x => {
                const qty = 1 + Math.floor(Math.random() * (x.type === 'crop' ? 3 : 2));
                base += x.price * qty;
                return { type: x.type, code: x.code, qty };
            });
            db.orders.push({
                id: this._id(db), user_id: uid, npc_name, npc_avatar, items,
                reward_gold: Math.round(base * (1.35 + Math.random() * 0.3)),
                reward_exp: Math.max(25, Math.round(base * 0.45)),
                reward_diamonds: Math.random() < 0.2 ? 1 : 0,
                is_airship: 0, created_at: this.now(),
            });
        }
        // Airship order
        const hasAir = db.orders.some(o => o.user_id === uid && o.is_airship);
        if (!hasAir && this.now() - (user.last_airship_at || 0) >= Number(db.config.airship_cooldown_sec || 90)) {
            const chosen = [...availPlants].sort(() => Math.random() - 0.5).slice(0, Math.min(3, availPlants.length));
            let base = 0;
            const items = chosen.map(p => {
                const qty = 2 + Math.floor(Math.random() * 3);
                base += p.sell_price * qty;
                return { type: 'crop', code: p.code, qty };
            });
            db.orders.push({
                id: this._id(db), user_id: uid, npc_name: 'Khinh Khí Cầu Hoàng Gia', npc_avatar: 'airship', items,
                reward_gold: Math.round(base * 1.85), reward_exp: Math.max(60, Math.round(base * 0.75)),
                reward_diamonds: 2 + Math.floor(Math.random() * 3), is_airship: 1, created_at: this.now(),
            });
        }
    },

    _maybeBugs(db, uid) {
        const now = this.now();
        const user = db.users.find(u => u.id === uid);
        if (user && (user.bug_cooldown_until || 0) > now) return;
        const baseChance = Number(db.config.bug_spawn_chance || 0.38);
        for (const s of db.garden_slots) {
            if (s.user_id !== uid) continue;
            if (!s.plant_code && s.has_bug) {
                s.has_bug = 0;
                s.bug_type = null;
                continue;
            }
            if (s.plant_code && !s.has_bug && s.planted_at && now >= s.planted_at + (s.grow_duration || 0)) {
                if ((s.bug_cleared_at || 0) + 90 > now) continue;
                const pot = db.pots.find(p => p.code === s.pot_code);
                const bonus = (pot ? pot.bug_bonus : 0) / 100;
                if (Math.random() < Math.min(0.65, baseChance + bonus) * 0.12) {
                    s.has_bug = 1;
                    s.bug_type = this.BUG_TYPES[Math.floor(Math.random() * this.BUG_TYPES.length)];
                }
            }
        }
        if (user) user.bug_cooldown_until = now + 35;
    },

    _pickWheelPot(db, excludeCode = '') {
        const rare = (db.pots || []).filter(p => !['common', 'basic'].includes(p.tier) && p.code !== excludeCode);
        const pool = rare.length > 0 ? rare : (db.pots || []).filter(p => p.code !== excludeCode);
        if (!pool.length) return 'cloud_blue';
        return pool[Math.floor(Math.random() * pool.length)].code;
    },

    _serializeUser(u, cfg = null) {
        return {
            id: u.id, username: u.username, display_name: u.display_name, role: u.role, is_banned: !!u.is_banned,
            level: u.level, exp: u.exp, exp_needed: this.expNeeded(u.level, cfg),
            gold: u.gold, diamonds: u.diamonds, reputation: u.reputation,
            floors_unlocked: u.floors_unlocked, warehouse_capacity: u.warehouse_capacity,
            last_daily_claim: u.last_daily_claim || '', daily_streak: u.daily_streak || 0,
            daily_available: (u.last_daily_claim || '') !== this.today(),
            last_airship_at: u.last_airship_at || 0,
            total_harvests: u.total_harvests || 0, total_bugs_caught: u.total_bugs_caught || 0,
            total_orders_done: u.total_orders_done || 0, total_crafts: u.total_crafts || 0,
            wheel_pot_code: u.wheel_pot_code || '',
        };
    },

    _state(db, user, allowBugSpawn = false) {
        const uid = user.id;
        if (!user.wheel_pot_code) user.wheel_pot_code = this._pickWheelPot(db);
        this._ensureQuests(db, uid);
        this._ensureOrders(db, user);
        for (const s of db.garden_slots) {
            if (s.user_id === uid && !s.plant_code && s.has_bug) {
                s.has_bug = 0;
                s.bug_type = null;
            }
        }
        if (allowBugSpawn) this._maybeBugs(db, uid);
        this.saveDB(db);
        const td = this.today();
        return {
            server_time: this.now(),
            user: this._serializeUser(user, db.config),
            warehouse_used: this._warehouseUsed(db, uid),
            config: db.config,
            catalog: {
                plants: [...db.plants].sort((a, b) => a.unlock_level - b.unlock_level || a.seed_price - b.seed_price),
                pots: [...db.pots].sort((a, b) => a.unlock_level - b.unlock_level || a.price_gold - b.price_gold),
                machines: [...db.machines].sort((a, b) => a.unlock_level - b.unlock_level),
                recipes: db.recipes,
            },
            garden_slots: db.garden_slots.filter(s => s.user_id === uid).sort((a, b) => a.floor_index - b.floor_index || a.slot_index - b.slot_index),
            inventory: db.inventory.filter(i => i.user_id === uid && i.quantity > 0),
            user_machines: db.user_machines.filter(m => m.user_id === uid),
            orders: db.orders.filter(o => o.user_id === uid).sort((a, b) => b.is_airship - a.is_airship || a.id - b.id),
            daily_quests: db.daily_quests.filter(q => q.user_id === uid && q.quest_date === td),
            market_listings: [...db.market].sort((a, b) => b.created_at - a.created_at).slice(0, 40),
            leaderboard: db.users.filter(u => !u.is_banned).sort((a, b) => b.level - a.level || b.gold - a.gold).slice(0, 20)
                .map(u => ({ id: u.id, username: u.username, display_name: u.display_name, level: u.level, gold: u.gold, reputation: u.reputation, floors_unlocked: u.floors_unlocked, total_harvests: u.total_harvests })),
            helped_today: db.friend_helps.filter(h => h.helper_id === uid && h.help_date === td).map(h => h.target_user_id),
        };
    },

    handle(method, rawPath, body = {}, token = '') {
        const db = this.loadDB();
        const [path, qs] = rawPath.split('?');
        const params = new URLSearchParams(qs || '');
        const fail = (msg) => { throw new Error(msg); };

        // Auth routes
        if (method === 'POST' && path === '/api/auth/register') {
            const u = String(body.username || '').trim().toLowerCase();
            const d = String(body.display_name || '').trim() || u;
            const p = String(body.password || '');
            if (u.length < 3 || u.length > 24 || !/^[a-z0-9_]+$/.test(u)) fail('Tên đăng nhập từ 3-24 ký tự (chữ, số, _)');
            if (p.length < 4) fail('Mật khẩu phải từ 4 ký tự trở lên');
            if (db.users.find(x => x.username === u)) fail('Tên đăng nhập đã tồn tại');
            const user = this._createUser(db, u, d, p, 'player', false);
            const tok = 'loc_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
            db.sessions[tok] = user.id;
            return { token: tok, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/auth/login') {
            const u = String(body.username || '').trim().toLowerCase();
            const p = String(body.password || '');
            const user = db.users.find(x => x.username === u && x.password === p);
            if (!user) fail('Sai tên đăng nhập hoặc mật khẩu');
            if (user.is_banned) fail('Tài khoản này đã bị khóa');
            const tok = 'loc_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
            db.sessions[tok] = user.id;
            return { token: tok, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/auth/logout') {
            if (token) delete db.sessions[token];
            this.saveDB(db);
            return { ok: true };
        }

        // Require auth
        const uid = db.sessions[token];
        const user = db.users.find(x => x.id === uid);
        if (!user) fail('Phiên đăng nhập hết hạn, vui lòng đăng nhập lại');
        if (user.is_banned) fail('Tài khoản đã bị khóa');
        const cfg = db.config;

        if (method === 'GET' && path === '/api/state') return this._state(db, user, true);
        if (method === 'GET' && path === '/api/auth/me') return { user: this._serializeUser(user, db.config) };

        // Friends garden
        if (method === 'GET' && path === '/api/friends/garden') {
            const tid = Number(params.get('user_id') || 0);
            const target = db.users.find(x => x.id === tid && !x.is_banned);
            if (!target) fail('Không tìm thấy khu vườn người chơi');
            const helped = db.friend_helps.some(h => h.helper_id === uid && h.target_user_id === tid && h.help_date === this.today());
            return {
                owner: { id: target.id, username: target.username, display_name: target.display_name, level: target.level, gold: target.gold, reputation: target.reputation, floors_unlocked: target.floors_unlocked },
                garden_slots: db.garden_slots.filter(s => s.user_id === tid),
                can_help: tid !== uid && !helped,
                server_time: this.now(),
            };
        }

        // Garden actions
        if (method === 'POST' && path === '/api/garden/place-pot') {
            const hasCoords = body.floor_index !== undefined && body.floor_index !== null && body.slot_index !== undefined && body.slot_index !== null;
            const slot = hasCoords
                ? db.garden_slots.find(s => s.user_id === uid && Number(s.floor_index) === Number(body.floor_index) && Number(s.slot_index) === Number(body.slot_index))
                : db.garden_slots.find(s => s.id === Number(body.slot_id) && s.user_id === uid);
            if (!slot) fail('Ô mây không tồn tại');
            const validPotCodes = new Set((db.pots || []).map(p => p.code));
            // Align check with UI render: only block if slot truly holds a valid renderable pot!
            if (slot.pot_code && validPotCodes.has(slot.pot_code)) {
                fail('Ô này đã có chậu rồi');
            }
            // Auto-clean any ghost/invalid pot residue before placing
            if (slot.pot_code && !validPotCodes.has(slot.pot_code)) {
                slot.pot_code = null; slot.pot_level = 0; slot.plant_code = null; slot.planted_at = null; slot.grow_duration = null; slot.watered = 0; slot.has_bug = 0; slot.bug_type = null;
            }
            if (!validPotCodes.has(body.pot_code)) fail('Loại chậu không hợp lệ');
            if (this._getInv(db, uid, 'pot', body.pot_code) <= 0) fail('Bạn không có chậu này trong kho');
            this._addInv(db, uid, 'pot', body.pot_code, -1);
            slot.pot_code = body.pot_code;
            slot.pot_level = 0;
            return { ok: true, message: 'Đã đặt chậu lên tầng mây!', state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/garden/remove-pot') {
            const slot = db.garden_slots.find(s => s.id === Number(body.slot_id) && s.user_id === uid);
            if (!slot || !slot.pot_code) fail('Không có chậu để cất');
            if (slot.plant_code) fail('Hãy thu hoạch cây trước khi cất chậu');
            this._addInv(db, uid, 'pot', slot.pot_code, 1);
            slot.pot_code = null;
            slot.pot_level = 0;
            return { ok: true, message: 'Đã cất chậu vào kho!', state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/garden/plant') {
            const plant = db.plants.find(p => p.code === body.plant_code);
            if (!plant) fail('Loài cây không tồn tại');
            if (user.level < plant.unlock_level) fail(`Cần đạt Cấp ${plant.unlock_level} để trồng ${plant.name}`);
            const slots = body.plant_all
                ? db.garden_slots.filter(s => s.user_id === uid && s.pot_code && !s.plant_code)
                : db.garden_slots.filter(s => s.id === Number(body.slot_id) && s.user_id === uid);
            if (!slots.length) fail('Không có chậu trống để gieo hạt');
            const gSpeed = Math.max(0.1, Number(cfg.global_grow_speed_multiplier || 1));
            let cnt = 0;
            const now = this.now();
            for (const s of slots) {
                if (!s.pot_code || s.plant_code) continue;
                const invSeed = this._getInv(db, uid, 'seed', plant.code);
                if (invSeed <= 0 && user.gold < plant.seed_price) continue;
                const pot = db.pots.find(p => p.code === s.pot_code);
                const spd = (pot ? pot.speed_bonus : 0) + (s.pot_level || 0) * 4;
                s.plant_code = plant.code;
                s.planted_at = now;
                s.grow_duration = Math.max(4, plant.grow_time * (1 - Math.min(0.75, spd / 100)) / gSpeed);
                s.watered = 0; s.has_bug = 0; s.bug_type = null;
                if (invSeed > 0) this._addInv(db, uid, 'seed', plant.code, -1);
                else user.gold -= plant.seed_price;
                cnt++;
            }
            if (!cnt) fail('Không đủ Vàng để mua hạt giống');
            return { ok: true, message: `Đã gieo ${cnt} hạt ${plant.name}!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/garden/water') {
            const s = db.garden_slots.find(x => x.id === Number(body.slot_id) && x.user_id === uid);
            if (!s || !s.plant_code) fail('Không có cây đang trồng');
            if (s.watered) fail('Cây này đã được tưới nước rồi');
            s.grow_duration = Math.max(2, s.grow_duration * (1 - Number(cfg.water_speedup_percent || 20) / 100));
            s.watered = 1;
            return { ok: true, message: 'Đã tưới nước! Cây lớn nhanh hơn!', state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/garden/fertilize') {
            const s = db.garden_slots.find(x => x.id === Number(body.slot_id) && x.user_id === uid);
            if (!s || !s.plant_code) fail('Không có cây đang trồng');
            if (this._getInv(db, uid, 'special', 'fertilizer') <= 0) fail('Hết Phân Bón Thần Kỳ!');
            this._addInv(db, uid, 'special', 'fertilizer', -1);
            s.grow_duration = Math.max(1, s.grow_duration * (1 - Number(cfg.fertilizer_speedup_percent || 50) / 100));
            return { ok: true, message: 'Đã bón phân thần kỳ!', state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/garden/instant-grow') {
            const s = db.garden_slots.find(x => x.id === Number(body.slot_id) && x.user_id === uid);
            if (!s || !s.plant_code) fail('Không có cây đang trồng');
            if (user.diamonds < 1) fail('Cần 1 Kim Cương');
            user.diamonds -= 1;
            s.grow_duration = 0;
            return { ok: true, message: 'Cây đã nở rộ ngay lập tức!', state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/garden/harvest') {
            const now = this.now();
            const slots = body.harvest_all
                ? db.garden_slots.filter(s => s.user_id === uid && s.plant_code)
                : db.garden_slots.filter(s => s.id === Number(body.slot_id) && s.user_id === uid);
            let used = this._warehouseUsed(db, uid), cap = user.warehouse_capacity;
            let crops = 0, exp = 0, bonusG = 0, count = 0;
            for (const s of slots) {
                if (!s.plant_code || now < (s.planted_at || 0) + (s.grow_duration || 0)) continue;
                const plant = db.plants.find(p => p.code === s.plant_code);
                if (!plant) continue;
                if (used + plant.harvest_yield > cap) {
                    if (count === 0) fail('Kho chứa đã đầy! Hãy bán bớt hoặc nâng cấp Kho');
                    break;
                }
                const pot = db.pots.find(p => p.code === s.pot_code);
                const pl = s.pot_level || 0;
                const eb = (pot ? pot.exp_bonus : 0) + pl * 6;
                const gb = (pot ? pot.gold_bonus : 0) + pl * 5;
                this._addInv(db, uid, 'crop', plant.code, plant.harvest_yield);
                used += plant.harvest_yield; crops += plant.harvest_yield;
                exp += Math.round(plant.exp_reward * (1 + eb / 100));
                bonusG += Math.round(plant.sell_price * 0.25 * (gb / 100) * Number(cfg.gold_multiplier || 1));
                count++;
                s.plant_code = null; s.planted_at = null; s.grow_duration = null; s.watered = 0; s.has_bug = 0; s.bug_type = null;
            }
            if (!count) fail('Chưa có cây nào chín để thu hoạch');
            user.gold += bonusG;
            user.total_harvests += count;
            const lvl_res = this._addExp(db, user, exp);
            this._incQuest(db, uid, 'harvest_5', count);
            return { ok: true, message: `Thu hoạch ${count} chậu (+${crops} nông sản, +${lvl_res.exp_gained} EXP)!`, level_info: lvl_res, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/garden/catch-bug') {
            const now = this.now();
            const targets = body.catch_all
                ? db.garden_slots.filter(x => x.user_id === uid && x.plant_code && x.has_bug)
                : db.garden_slots.filter(x => x.id === Number(body.slot_id) && x.user_id === uid && x.plant_code && x.has_bug);
            if (!targets.length) {
                db.garden_slots.forEach(x => { if (x.user_id === uid && !x.plant_code) { x.has_bug = 0; x.bug_type = null; } });
                this.saveDB(db);
                fail('Không có sâu/bọ nào trên cây!');
            }
            let totalG = 0, totalExp = 0, stones = 0;
            const perG = Math.round(Number(cfg.bug_gold_reward || 35) * Number(cfg.gold_multiplier || 1));
            const perExp = Number(cfg.bug_exp_reward || 18);
            for (const s of targets) {
                s.has_bug = 0;
                s.bug_type = null;
                s.bug_cleared_at = now;
                totalG += perG;
                totalExp += perExp;
                if (Math.random() < 0.28) stones += 1;
            }
            user.gold += totalG;
            user.total_bugs_caught = (user.total_bugs_caught || 0) + targets.length;
            user.bug_cooldown_until = now + 60;
            const lvl_res = this._addExp(db, user, totalExp);
            this._incQuest(db, uid, 'bug_2', targets.length);
            if (stones > 0) this._addInv(db, uid, 'special', 'upgrade_stone', stones);
            return {
                ok: true,
                caught: targets.length,
                message: `🥅 Đã bắt sạch ${targets.length} sâu/bọ! +${totalG} Vàng, +${lvl_res.exp_gained} EXP${stones > 0 ? ` & +${stones} Đá Sao!` : ''}`,
                state: this._state(db, user, false)
            };
        }
        if (method === 'POST' && path === '/api/auth/change-password') {
            const oldP = String(body.old_password || '');
            const newP = String(body.new_password || '');
            if (newP.length < 4) fail('Mật khẩu mới phải có ít nhất 4 ký tự!');
            if (user.password && user.password !== oldP) fail('Mật khẩu hiện tại không đúng!');
            user.password = newP;
            this.saveDB(db);
            return { ok: true, message: '🔑 Đã đổi mật khẩu thành công!' };
        }
        if (method === 'POST' && path === '/api/garden/unlock-floor') {
            const fl = user.floors_unlocked;
            const nextNum = fl + 1;
            const req = this.floorUnlockReq(nextNum, cfg);
            if (user.level < req.reqLvl) fail(`Cần đạt Cấp ${req.reqLvl} để mở Tầng Mây ${nextNum}`);
            if (user.gold < req.gold) fail(`Cần ${req.gold.toLocaleString()} Vàng để mở Tầng Mây ${nextNum}`);
            if (req.stones > 0 && this._getInv(db, uid, 'special', 'upgrade_stone') < req.stones) {
                fail(`Cần ${req.stones} Đá Sao để mở Tầng Mây ${nextNum} (kiếm từ Đơn hàng / Bắt sâu)!`);
            }
            user.gold -= req.gold;
            if (req.stones > 0) this._addInv(db, uid, 'special', 'upgrade_stone', -req.stones);
            user.floors_unlocked += 1;
            for (let sl = 0; sl < Number(cfg.slots_per_floor || 6); sl++) {
                db.garden_slots.push({ id: this._id(db), user_id: uid, floor_index: fl, slot_index: sl, pot_code: null, pot_level: 0, plant_code: null, planted_at: null, grow_duration: null, watered: 0, has_bug: 0, bug_type: null });
            }
            return { ok: true, message: `🎉 Chúc mừng! Đã mở khóa Tầng Mây ${nextNum}!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/garden/upgrade-pot') {
            const s = db.garden_slots.find(x => x.id === Number(body.slot_id) && x.user_id === uid);
            if (!s || !s.pot_code) fail('Không có chậu để nâng cấp');
            const cur = s.pot_level || 0, maxL = Number(cfg.pot_upgrade_max_level || 5);
            if (cur >= maxL) fail(`Chậu đã đạt cấp tối đa +${maxL}!`);
            const gc = Number(cfg.pot_upgrade_base_cost || 250) * (cur + 1), sc = cur + 1;
            if (user.gold < gc) fail(`Cần ${gc} Vàng`);
            if (this._getInv(db, uid, 'special', 'upgrade_stone') < sc) fail(`Cần ${sc} Đá Sao`);
            if (body.use_charm && this._getInv(db, uid, 'special', 'lucky_charm') < 1) fail('Không có Bụi Phép May Mắn');
            user.gold -= gc;
            this._addInv(db, uid, 'special', 'upgrade_stone', -sc);
            if (body.use_charm) this._addInv(db, uid, 'special', 'lucky_charm', -1);
            const rate = Math.min(100, Math.max(25, Number(cfg.pot_upgrade_base_rate || 85) - cur * 12) + (body.use_charm ? 20 : 0));
            const ok = Math.random() * 100 <= rate;
            if (ok) s.pot_level = cur + 1;
            return { ok: true, success: ok, message: ok ? `Nâng cấp thành công! Chậu đã lên +${cur + 1} ✨` : `Cường hóa thất bại (${rate}%). Chậu giữ nguyên +${cur}.`, state: this._state(db, user) };
        }

        // Progressive Pot Crafting: Basic -> Gem -> Star -> Zodiac -> Myth/Event VIP!
        if (method === 'POST' && path === '/api/pots/craft') {
            const targetCode = String(body.target_code || '');
            const pot = db.pots.find(p => p.code === targetCode);
            if (!pot) fail('Không tìm thấy công thức chậu này!');
            const gemPool = ['quartz', 'agate', 'granite', 'jade_emerald', 'diamond_pot'];
            const starPool = ['star_shooting', 'star_evening', 'star_morning', 'star_venus', 'star_comet', 'star_bright'];
            const zodiacPool = ['zodiac_aries', 'zodiac_taurus', 'zodiac_gemini', 'zodiac_cancer', 'zodiac_leo', 'zodiac_virgo', 'zodiac_libra', 'zodiac_scorpio', 'zodiac_sagittarius', 'zodiac_capricorn', 'zodiac_aquarius', 'zodiac_pisces'];
            const mythPool = ['myth_zeus', 'myth_poseidon', 'myth_hades', 'myth_athena', 'myth_apollo', 'event_dragon_tet'];
            const basicPool = ['terracotta', 'bronze', 'ceramic_red', 'silver', 'cloud_blue', 'royal_gold'];

            const isGem = gemPool.includes(targetCode);
            const isStar = starPool.includes(targetCode);
            const isZodiac = zodiacPool.includes(targetCode);
            const isMyth = mythPool.includes(targetCode);
            if (!isGem && !isStar && !isZodiac && !isMyth) fail('Chậu này không thuộc hệ thống ghép Đá Quý / Sao / Hoàng Đạo / Thần Thoại!');

            const matPool = isGem ? basicPool : (isStar ? [...basicPool, ...gemPool] : (isZodiac ? starPool : zodiacPool));
            const goldCost = isGem ? 500 : (isStar ? Math.round((pot.price_gold || 1500) * 0.5) : (isZodiac ? 1800 : 3500));
            const stoneCost = isGem ? 1 : (isStar ? 2 : (isZodiac ? 3 : 5));

            const chosenMat = (body.material_pot && matPool.includes(body.material_pot) && this._getInv(db, uid, 'pot', body.material_pot) > 0)
                ? body.material_pot
                : matPool.find(c => this._getInv(db, uid, 'pot', c) > 0);
            if (!chosenMat) {
                const msgMap = isGem
                    ? 'Cần ít nhất 1 Chậu Cơ Bản (Đất/Đồng/Gốm/Bạc/Vàng) trong Kho để ghép Chậu Đá Quý!'
                    : (isStar
                        ? 'Cần ít nhất 1 Chậu Cơ Bản hoặc Chậu Đá Quý trong Kho để ghép Chậu Sao!'
                        : (isZodiac
                            ? 'Cần ít nhất 1 Chậu Sao trong Kho để tiến hóa thành Chậu Hoàng Đạo!'
                            : 'Cần ít nhất 1 Chậu Hoàng Đạo trong Kho để tiến hóa thành Chậu Thần Thoại VIP!'));
                fail(msgMap);
            }
            if (user.gold < goldCost) fail(`Cần ${goldCost.toLocaleString()} Vàng để ghép ${pot.name}!`);
            if (this._getInv(db, uid, 'special', 'upgrade_stone') < stoneCost) fail(`Cần ${stoneCost} Đá Sao (kiếm từ Bắt sâu, Đơn hàng, Vòng quay)!`);

            user.gold -= goldCost;
            this._addInv(db, uid, 'pot', chosenMat, -1);
            this._addInv(db, uid, 'special', 'upgrade_stone', -stoneCost);
            this._addInv(db, uid, 'pot', targetCode, 1);
            this._addExp(db, user, isMyth ? 150 : (isZodiac ? 80 : (isStar ? 40 : 25)));
            this.saveDB(db);
            return { ok: true, message: `✨ Ghép thành công ${pot.name}! Chậu đã vào Kho Chứa.`, state: this._state(db, user) };
        }

        // Shop & Warehouse
        if (method === 'POST' && path === '/api/shop/buy') {
            if (body.item_type === 'seed') {
                const sqty = Math.max(1, Math.min(9999, Math.floor(Number(body.quantity || 1))));
                const plant = db.plants.find(p => p.code === body.item_code);
                if (!plant) fail('Hạt giống không tồn tại');
                if (user.level < plant.unlock_level) fail(`Cần đạt Cấp ${plant.unlock_level} để mua ${plant.name}`);
                const totalGold = plant.seed_price * sqty;
                if (user.gold < totalGold) fail(`Không đủ Vàng (cần ${totalGold.toLocaleString()} Vàng)`);
                user.gold -= totalGold;
                this._addInv(db, uid, 'seed', plant.code, sqty);
                return { ok: true, message: `+${sqty.toLocaleString()} ${plant.name}`, state: this._state(db, user, false) };
            }
            const qty = Math.max(1, Math.min(50, Number(body.quantity || 1)));
            if (body.item_type === 'pot') {
                const pot = db.pots.find(p => p.code === body.item_code);
                if (!pot) fail('Chậu không tồn tại');
                if (user.level < pot.unlock_level) fail(`Cần Cấp ${pot.unlock_level}`);
                if (user.gold < pot.price_gold * qty || user.diamonds < pot.price_diamonds * qty) fail('Không đủ Vàng hoặc Kim Cương');
                user.gold -= pot.price_gold * qty; user.diamonds -= pot.price_diamonds * qty;
                this._addInv(db, uid, 'pot', pot.code, qty);
                return { ok: true, message: `Đã mua ${qty} ${pot.name}!`, state: this._state(db, user) };
            }
            if (body.item_type === 'pet_food') {
                const fqty = Math.max(1, Math.min(999, Math.floor(Number(body.quantity || 1))));
                const foods = {
                    pet_food_basic: ['Bánh Quy Cỏ Mây', 150, 0],
                    pet_food_deluxe: ['Súp Thần Tiên', 450, 0],
                    pet_food_royal: ['Tiệc Hoàng Kim', 0, 8],
                };
                const f = foods[body.item_code];
                if (!f) fail('Thức ăn thú cưng không hợp lệ');
                if (user.gold < f[1] * fqty || user.diamonds < f[2] * fqty) fail('Không đủ Vàng hoặc Kim Cương');
                user.gold -= f[1] * fqty; user.diamonds -= f[2] * fqty;
                this._addInv(db, uid, 'pet_food', body.item_code, fqty);
                return { ok: true, message: `+${fqty.toLocaleString()} ${f[0]}!`, state: this._state(db, user, false) };
            }
            const sp = {
                fertilizer: ['Phân Bón Thần Kỳ', Number(cfg.fertilizer_price_gold || 120), 0],
                upgrade_stone: ['Đá Sao Nâng Cấp', Number(cfg.upgrade_stone_price_gold || 180), 0],
                lucky_charm: ['Bụi Phép May Mắn', 0, Number(cfg.lucky_charm_price_diamonds || 3)],
            }[body.item_code];
            if (!sp) fail('Vật phẩm không hợp lệ');
            if (user.gold < sp[1] * qty || user.diamonds < sp[2] * qty) fail('Không đủ Vàng hoặc Kim Cương');
            user.gold -= sp[1] * qty; user.diamonds -= sp[2] * qty;
            this._addInv(db, uid, 'special', body.item_code, qty);
            return { ok: true, message: `Đã mua ${qty} ${sp[0]}!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/pets/consume-food') {
            const foodCode = String(body.food_code || '').trim();
            const qty = Math.max(1, Math.min(200, Math.floor(Number(body.quantity || 1))));
            const have = this._getInv(db, uid, 'pet_food', foodCode);
            if (have < qty) fail(`Không đủ thức ăn trong kho (cần ${qty}, hiện có ${have})`);
            this._addInv(db, uid, 'pet_food', foodCode, -qty);
            return { ok: true, state: this._state(db, user, false) };
        }
        if (method === 'POST' && path === '/api/warehouse/sell') {
            const qty = Math.max(1, Number(body.quantity || 1));
            if (this._getInv(db, uid, body.item_type, body.item_code) < qty) fail('Không đủ hàng trong kho');
            let price = 10;
            if (body.item_type === 'crop') price = db.plants.find(p => p.code === body.item_code)?.sell_price || 10;
            else if (body.item_type === 'product') price = db.recipes.find(r => r.code === body.item_code)?.sell_price || 50;
            else fail('Không thể bán trực tiếp vật phẩm này');
            const total = Math.round(price * qty * Number(cfg.gold_multiplier || 1));
            this._addInv(db, uid, body.item_type, body.item_code, -qty);
            user.gold += total;
            return { ok: true, message: `Đã bán ${qty} vật phẩm thu về +${total} Vàng!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/warehouse/upgrade') {
            const cost = Number(cfg.warehouse_upgrade_cost || 400), step = Number(cfg.warehouse_upgrade_step || 25);
            if (user.gold < cost) fail(`Cần ${cost} Vàng`);
            user.gold -= cost; user.warehouse_capacity += step;
            return { ok: true, message: `Đã mở rộng Kho thêm +${step} sức chứa!`, state: this._state(db, user) };
        }

        // Machines
        if (method === 'POST' && path === '/api/machines/build') {
            const m = db.machines.find(x => x.code === body.machine_code);
            if (!m) fail('Máy không tồn tại');
            if (db.user_machines.some(x => x.user_id === uid && x.machine_code === m.code)) fail('Bạn đã xây máy này rồi');
            if (user.level < m.unlock_level) fail(`Cần Cấp ${m.unlock_level}`);
            if (user.gold < m.build_cost) fail(`Cần ${m.build_cost} Vàng`);
            user.gold -= m.build_cost;
            db.user_machines.push({ id: this._id(db), user_id: uid, machine_code: m.code, level: 1, crafting_recipe: null, craft_started_at: null, craft_duration: null });
            return { ok: true, message: `Đã xây dựng ${m.name}!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/machines/craft') {
            const r = db.recipes.find(x => x.code === body.recipe_code);
            if (!r) fail('Công thức không tồn tại');
            const um = db.user_machines.find(x => x.user_id === uid && x.machine_code === r.machine_code);
            if (!um) fail('Bạn chưa xây máy tương ứng');
            if (um.crafting_recipe) fail('Máy đang chạy');
            for (const [pc, q] of Object.entries(r.ingredients)) {
                if (this._getInv(db, uid, 'crop', pc) < q) fail('Chưa đủ nguyên liệu trong kho');
            }
            for (const [pc, q] of Object.entries(r.ingredients)) this._addInv(db, uid, 'crop', pc, -q);
            um.crafting_recipe = r.code;
            um.craft_started_at = this.now();
            um.craft_duration = Math.max(5, r.craft_time / Math.max(0.1, Number(cfg.global_grow_speed_multiplier || 1)));
            return { ok: true, message: `Đang chế biến ${r.name}...`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/machines/collect') {
            const um = db.user_machines.find(x => x.user_id === uid && x.machine_code === body.machine_code);
            if (!um || !um.crafting_recipe) fail('Không có sản phẩm để nhận');
            if (this.now() < (um.craft_started_at || 0) + (um.craft_duration || 0)) fail('Chưa chế biến xong');
            if (this._warehouseUsed(db, uid) + 1 > user.warehouse_capacity) fail('Kho chứa đã đầy!');
            const r = db.recipes.find(x => x.code === um.crafting_recipe);
            this._addInv(db, uid, 'product', um.crafting_recipe, 1);
            um.crafting_recipe = null; um.craft_started_at = null; um.craft_duration = null;
            user.total_crafts += 1;
            const lvl = this._addExp(db, user, r ? r.exp_reward : 30);
            this._incQuest(db, uid, 'craft_1', 1);
            return { ok: true, message: `Nhận ${r ? r.name : 'thành phẩm'} (+${lvl.exp_gained} EXP)!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/machines/instant') {
            const um = db.user_machines.find(x => x.user_id === uid && x.machine_code === body.machine_code);
            if (!um || !um.crafting_recipe) fail('Máy không đang chạy');
            if (user.diamonds < 1) fail('Cần 1 Kim Cương');
            user.diamonds -= 1; um.craft_duration = 0;
            return { ok: true, message: 'Đã tăng tốc chế biến hoàn tất!', state: this._state(db, user) };
        }

        // Orders
        if (method === 'POST' && path === '/api/orders/deliver') {
            const idx = db.orders.findIndex(o => o.id === Number(body.order_id) && o.user_id === uid);
            if (idx < 0) fail('Đơn hàng không tồn tại');
            const o = db.orders[idx];
            for (const it of o.items) if (this._getInv(db, uid, it.type, it.code) < it.qty) fail('Chưa đủ hàng trong kho');
            for (const it of o.items) this._addInv(db, uid, it.type, it.code, -it.qty);
            db.orders.splice(idx, 1);
            const rg = Math.round(o.reward_gold * Number(cfg.gold_multiplier || 1));
            user.gold += rg; user.diamonds += o.reward_diamonds || 0;
            user.reputation += o.is_airship ? 15 : 5;
            user.total_orders_done += 1;
            if (o.is_airship) { user.last_airship_at = this.now(); this._addInv(db, uid, 'special', 'upgrade_stone', 2); }
            const lvl = this._addExp(db, user, o.reward_exp);
            this._incQuest(db, uid, 'order_2', 1);
            return { ok: true, message: `Giao đơn thành công! +${rg} Vàng, +${lvl.exp_gained} EXP!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/orders/refresh') {
            db.orders = db.orders.filter(o => !(o.id === Number(body.order_id) && o.user_id === uid && !o.is_airship));
            return { ok: true, message: 'Đã đổi đơn hàng mới!', state: this._state(db, user) };
        }

        // Market
        if (method === 'POST' && path === '/api/market/list') {
            const qty = Math.max(1, Number(body.quantity || 1)), tp = Math.max(10, Number(body.total_price || 50));
            if (this._getInv(db, uid, body.item_type, body.item_code) < qty) fail('Không đủ hàng trong kho');
            this._addInv(db, uid, body.item_type, body.item_code, -qty);
            db.market.push({ id: this._id(db), seller_id: uid, seller_name: user.display_name, item_type: body.item_type, item_code: body.item_code, quantity: qty, total_price: tp, created_at: this.now() });
            return { ok: true, message: 'Đã đăng bán lên Chợ Trời!', state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/market/buy') {
            const idx = db.market.findIndex(m => m.id === Number(body.listing_id));
            if (idx < 0) fail('Món hàng đã được mua');
            const m = db.market[idx];
            if (m.seller_id === uid) fail('Không thể tự mua hàng của mình');
            if (user.gold < m.total_price) fail('Không đủ Vàng');
            user.gold -= m.total_price;
            const seller = db.users.find(u => u.id === m.seller_id);
            if (seller) seller.gold += m.total_price;
            this._addInv(db, uid, m.item_type, m.item_code, m.quantity);
            db.market.splice(idx, 1);
            return { ok: true, message: 'Mua hàng thành công!', state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/market/cancel') {
            const idx = db.market.findIndex(m => m.id === Number(body.listing_id) && m.seller_id === uid);
            if (idx < 0) fail('Không tìm thấy tin đăng');
            const m = db.market[idx];
            this._addInv(db, uid, m.item_type, m.item_code, m.quantity);
            db.market.splice(idx, 1);
            return { ok: true, message: 'Đã thu hồi về kho!', state: this._state(db, user) };
        }

        // Daily / Quests / Wheel / Friends
        if (method === 'POST' && path === '/api/daily/claim') {
            if (user.last_daily_claim === this.today()) fail('Hôm nay bạn đã điểm danh rồi!');
            user.daily_streak = (user.daily_streak || 0) + 1;
            const rg = Number(cfg.daily_gold_reward || 350) + Math.min(user.daily_streak, 7) * 50;
            const rd = Number(cfg.daily_diamond_reward || 5);
            user.gold += rg; user.diamonds += rd; user.last_daily_claim = this.today();
            this._addInv(db, uid, 'special', 'fertilizer', 2);
            return { ok: true, message: `Điểm danh ngày ${user.daily_streak}! +${rg} Vàng & +${rd} Kim Cương!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/quests/claim') {
            const q = db.daily_quests.find(x => x.id === Number(body.quest_id) && x.user_id === uid);
            if (!q || q.claimed || q.progress < q.target) fail('Nhiệm vụ chưa hoàn thành');
            q.claimed = 1; user.gold += q.reward_gold; user.diamonds += q.reward_diamonds;
            return { ok: true, message: `Nhận thưởng nhiệm vụ: +${q.reward_gold}🪙 & +${q.reward_diamonds}💎!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/wheel/reroll') {
            const rerollCost = Number(cfg.wheel_reroll_cost_gold || 1000);
            if (user.gold < rerollCost) fail(`Cần ${rerollCost.toLocaleString('vi-VN')} Vàng để đổi Chậu Ô 8!`);
            user.gold -= rerollCost;
            const newCode = this._pickWheelPot(db, user.wheel_pot_code || '');
            user.wheel_pot_code = newCode;
            const potObj = db.pots.find(p => p.code === newCode);
            const potName = potObj ? potObj.name : newCode;
            return {
                ok: true,
                new_pot_code: newCode,
                new_pot_name: potName,
                message: `🔄 Đã đổi giải Đặc Biệt Ô 8 thành ${potName}!`,
                state: this._state(db, user),
            };
        }
        if (method === 'POST' && path === '/api/wheel/spin') {
            const cost = Number(cfg.wheel_spin_cost_gold || 200);
            if (user.gold < cost) fail(`Cần ${cost} Vàng`);
            user.gold -= cost;
            if (!user.wheel_pot_code) user.wheel_pot_code = this._pickWheelPot(db);
            const slot8Code = user.wheel_pot_code;
            const slot8Pot = db.pots.find(p => p.code === slot8Code);
            const slot8Name = slot8Pot ? slot8Pot.name : 'Chậu Quý Hiếm';
            const prizes = [
                ['gold', 150, '150 Vàng', 25], ['gold', 450, '450 Vàng', 20], ['gold', 900, '900 Vàng Lớn!', 10],
                ['diamonds', 4, '4 Kim Cương', 12], ['diamonds', 10, '10 Kim Cương VIP!', 5],
                ['special:fertilizer', 3, '3 Phân Bón Thần Kỳ', 13], ['special:upgrade_stone', 2, '2 Đá Sao Nâng Cấp', 10],
                [`pot:${slot8Code}`, 1, `🌟 GIẢI ĐẶC BIỆT: ${slot8Name}!`, 5],
            ];
            const totalW = prizes.reduce((a, p) => a + p[3], 0);
            let r = Math.random() * totalW, idx = 0;
            for (let i = 0; i < prizes.length; i++) { r -= prizes[i][3]; if (r <= 0) { idx = i; break; } }
            const [pt, amt, label] = prizes[idx];
            if (pt === 'gold') user.gold += amt;
            else if (pt === 'diamonds') user.diamonds += amt;
            else { const [it, ic] = pt.split(':'); this._addInv(db, uid, it, ic, amt); }
            return { ok: true, prize_index: idx, prize_label: label, message: `Vòng quay dừng ở: ${label}!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/friends/help') {
            const tid = Number(body.target_user_id || 0);
            if (tid === uid) fail('Không thể tự giúp vườn của mình');
            if (db.friend_helps.some(h => h.helper_id === uid && h.target_user_id === tid && h.help_date === this.today())) fail('Hôm nay đã tưới giúp rồi');
            db.friend_helps.push({ helper_id: uid, target_user_id: tid, help_date: this.today() });
            user.gold += 80; user.reputation += 10;
            const lvl = this._addExp(db, user, 25);
            return { ok: true, message: `Đã tưới giúp hàng xóm! +80🪙 & +${lvl.exp_gained} EXP!`, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/friends/coop-reward') {
            const g = Math.max(0, Number(body.gold || 20));
            const e = Math.max(0, Number(body.exp || 10));
            user.gold += g;
            user.reputation += 5;
            if (body.drop_stone) this._addInv(db, uid, 'special', 'upgrade_stone', 1);
            const lvl = this._addExp(db, user, e);
            return { ok: true, level_info: lvl, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/friends/steal-reward') {
            const pcode = String(body.plant_code || '');
            if (pcode) this._addInv(db, uid, 'crop', pcode, 1);
            const lvl = this._addExp(db, user, Number(body.exp || 15));
            return { ok: true, level_info: lvl, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/friends/blindbag-send-reward') {
            const lvl = this._addExp(db, user, Number(body.exp || 30));
            return { ok: true, level_info: lvl, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/mailbox/claim') {
            const itype = String(body.item_type || '').trim();
            const icode = String(body.item_code || '').trim();
            const qty = Math.max(1, Number(body.quantity || 1));
            if (itype === 'currency') {
                if (icode === 'gold') user.gold += qty;
                else if (icode === 'diamonds') user.diamonds += qty;
            } else if (['pot', 'crop', 'seed', 'product', 'special'].includes(itype)) {
                this._addInv(db, uid, itype, icode, qty);
            }
            return { ok: true, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/friends/blindbag-open') {
            const roll = Math.random();
            const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
            const allPlants = db.plants || [];
            const allPots = db.pots || [];
            let rarity, rarity_label, prize_type, prize_code, prize_name, amount;
            if (roll < 0.35) {
                rarity = 'common'; rarity_label = '😅 Đồ Dỏm (Hên Xui)';
                const c = pick(['gold_small', 'seed_common', 'fert_1']);
                if (c === 'gold_small') {
                    amount = pick([50, 80, 120, 150]); user.gold += amount;
                    prize_type = 'gold'; prize_code = 'gold'; prize_name = `${amount} Vàng`;
                } else if (c === 'seed_common') {
                    const pool = allPlants.filter(p => p.unlock_level <= 5);
                    const pl = pick(pool.length ? pool : allPlants);
                    amount = pick([1, 2]); this._addInv(db, uid, 'seed', pl.code, amount);
                    prize_type = 'seed'; prize_code = pl.code; prize_name = `Hạt ${pl.name}`;
                } else {
                    amount = 1; this._addInv(db, uid, 'special', 'fertilizer', 1);
                    prize_type = 'special'; prize_code = 'fertilizer'; prize_name = 'Phân Bón Thần Kỳ';
                }
            } else if (roll < 0.65) {
                rarity = 'good'; rarity_label = '🌿 Đồ Khá Ngon';
                const c = pick(['gold_med', 'diamonds_small', 'fert_3', 'seed_rare']);
                if (c === 'gold_med') {
                    amount = pick([300, 450, 600]); user.gold += amount;
                    prize_type = 'gold'; prize_code = 'gold'; prize_name = `${amount} Vàng`;
                } else if (c === 'diamonds_small') {
                    amount = pick([2, 3, 5]); user.diamonds += amount;
                    prize_type = 'diamonds'; prize_code = 'diamonds'; prize_name = `${amount} Kim Cương`;
                } else if (c === 'fert_3') {
                    amount = pick([2, 3]); this._addInv(db, uid, 'special', 'fertilizer', amount);
                    prize_type = 'special'; prize_code = 'fertilizer'; prize_name = 'Phân Bón Thần Kỳ';
                } else {
                    const pool = allPlants.filter(p => p.unlock_level >= 8);
                    const pl = pick(pool.length ? pool : allPlants);
                    amount = pick([1, 2]); this._addInv(db, uid, 'seed', pl.code, amount);
                    prize_type = 'seed'; prize_code = pl.code; prize_name = `Hạt ${pl.name}`;
                }
            } else if (roll < 0.85) {
                rarity = 'rare'; rarity_label = '✨ ĐỒ HIẾM!';
                const c = pick(['gold_big', 'stone', 'diamonds_med', 'pot_gem']);
                if (c === 'gold_big') {
                    amount = pick([1000, 1500, 1800]); user.gold += amount;
                    prize_type = 'gold'; prize_code = 'gold'; prize_name = `${amount.toLocaleString('vi-VN')} Vàng`;
                } else if (c === 'stone') {
                    amount = pick([2, 3]); this._addInv(db, uid, 'special', 'upgrade_stone', amount);
                    prize_type = 'special'; prize_code = 'upgrade_stone'; prize_name = 'Đá Sao Nâng Cấp';
                } else if (c === 'diamonds_med') {
                    amount = pick([8, 10, 12]); user.diamonds += amount;
                    prize_type = 'diamonds'; prize_code = 'diamonds'; prize_name = `${amount} Kim Cương`;
                } else {
                    const pool = allPots.filter(p => ['gem', 'rare', 'epic'].includes(p.tier));
                    const pot = pick(pool.length ? pool : allPots);
                    amount = 1; this._addInv(db, uid, 'pot', pot.code, 1);
                    prize_type = 'pot'; prize_code = pot.code; prize_name = pot.name;
                }
            } else {
                rarity = 'legendary'; rarity_label = '👑 CỰC XỊN — NHÂN PHẨM ĐỈNH!';
                const c = pick(['pot_star', 'pot_zodiac', 'pot_myth', 'diamonds_vip']);
                if (c === 'diamonds_vip') {
                    amount = 20; user.diamonds += amount;
                    prize_type = 'diamonds'; prize_code = 'diamonds'; prize_name = '20 Kim Cương VIP';
                } else {
                    const tmap = { pot_star: ['star'], pot_zodiac: ['zodiac'], pot_myth: ['vip', 'legendary', 'mythic', 'event'] };
                    let pool = allPots.filter(p => tmap[c].includes(p.tier));
                    if (!pool.length) pool = allPots.filter(p => !['common', 'basic'].includes(p.tier));
                    const pot = pick(pool.length ? pool : allPots);
                    amount = 1; this._addInv(db, uid, 'pot', pot.code, 1);
                    prize_type = 'pot'; prize_code = pot.code; prize_name = pot.name;
                }
            }
            return { ok: true, rarity, rarity_label, prize_type, prize_code, prize_name, amount, state: this._state(db, user) };
        }
        if (method === 'POST' && path === '/api/cloud/import') {
            const cdata = body.cloud_data;
            if (!cdata) fail('Thiếu dữ liệu đám mây');
            user.display_name = cdata.displayName || user.display_name;
            user.level = Math.max(1, Number(cdata.level || user.level));
            user.exp = Math.max(0, Number(cdata.exp || 0));
            user.gold = Math.max(0, Number(cdata.gold ?? user.gold));
            user.diamonds = Math.max(0, Number(cdata.diamonds ?? user.diamonds));
            user.reputation = Math.max(0, Number(cdata.reputation || 0));
            user.floors_unlocked = Math.max(1, Number(cdata.floors_unlocked || 2));
            user.warehouse_capacity = Math.max(40, Number(cdata.warehouse_capacity || 60));
            if (cdata.wheel_pot_code) user.wheel_pot_code = String(cdata.wheel_pot_code);
            if (Array.isArray(cdata.garden_slots) && cdata.garden_slots.length > 0) {
                const validPotCodes = new Set((db.pots || []).map(p => p.code));
                const validPlantCodes = new Set((db.plants || []).map(p => p.code));
                const slotsPerFloor = Number(db.config?.slots_per_floor || 6);
                const floorsUnlocked = Math.max(1, Number(user.floors_unlocked || 2));
                const otherSlots = db.garden_slots.filter(s => s.user_id !== uid);
                // Advance nextId past all existing & incoming IDs so _id(db) NEVER collides!
                let maxId = Number(db.nextId || 1);
                for (const x of [...otherSlots, ...cdata.garden_slots, ...(db.users || []), ...(db.user_machines || [])]) {
                    const n = Number(x?.id || 0);
                    if (n > maxId) maxId = n;
                }
                db.nextId = maxId;

                const usedIds = new Set(otherSlots.map(s => Number(s.id)));
                const byCoord = new Map();
                for (const raw of cdata.garden_slots) {
                    if (!raw || typeof raw !== 'object') continue;
                    const fl = Number(raw.floor_index);
                    const sl = Number(raw.slot_index);
                    if (!Number.isInteger(fl) || fl < 0 || !Number.isInteger(sl) || sl < 0 || sl >= slotsPerFloor) continue;
                    const key = `${fl}:${sl}`;
                    const rawPot = (typeof raw.pot_code === 'string' && validPotCodes.has(raw.pot_code.trim())) ? raw.pot_code.trim() : null;
                    const rawPlant = (rawPot && typeof raw.plant_code === 'string' && validPlantCodes.has(raw.plant_code.trim())) ? raw.plant_code.trim() : null;
                    let sid = Number(raw.id || 0);
                    if (!sid || usedIds.has(sid)) sid = this._id(db);
                    usedIds.add(sid);
                    const clean = {
                        ...raw,
                        id: sid,
                        user_id: uid,
                        floor_index: fl,
                        slot_index: sl,
                        pot_code: rawPot,
                        pot_level: rawPot ? Number(raw.pot_level || 0) : 0,
                        plant_code: rawPlant,
                        planted_at: rawPlant ? (raw.planted_at || null) : null,
                        grow_duration: rawPlant ? (raw.grow_duration || null) : null,
                        watered: rawPlant ? (raw.watered ? 1 : 0) : 0,
                        has_bug: rawPlant ? (raw.has_bug ? 1 : 0) : 0,
                        bug_type: (rawPlant && raw.has_bug) ? (raw.bug_type || null) : null,
                    };
                    if (!byCoord.has(key) || (clean.pot_code && !byCoord.get(key).pot_code)) {
                        byCoord.set(key, clean);
                    }
                }
                for (let fl = 0; fl < floorsUnlocked; fl++) {
                    for (let sl = 0; sl < slotsPerFloor; sl++) {
                        const key = `${fl}:${sl}`;
                        if (!byCoord.has(key)) {
                            const sid = this._id(db);
                            usedIds.add(sid);
                            byCoord.set(key, {
                                id: sid, user_id: uid, floor_index: fl, slot_index: sl,
                                pot_code: null, pot_level: 0, plant_code: null, planted_at: null,
                                grow_duration: null, watered: 0, has_bug: 0, bug_type: null
                            });
                        }
                    }
                }
                db.garden_slots = [...otherSlots, ...Array.from(byCoord.values())];
            }
            if (Array.isArray(cdata.inventory)) {
                db.inventory = db.inventory.filter(i => i.user_id !== uid);
                for (const it of cdata.inventory) {
                    db.inventory.push({ ...it, user_id: uid });
                }
            }
            if (Array.isArray(cdata.user_machines)) {
                db.user_machines = db.user_machines.filter(m => m.user_id !== uid);
                for (const m of cdata.user_machines) {
                    db.user_machines.push({ ...m, user_id: uid });
                }
            }
            return { ok: true, state: this._state(db, user) };
        }

        // Admin API
        if (path.startsWith('/api/admin/')) {
            if (user.role !== 'admin') fail('Chỉ Admin mới có quyền truy cập');
            if (method === 'GET' && path === '/api/admin/overview') {
                return { config: db.config, users: db.users, plants: db.plants, pots: db.pots, machines: db.machines, recipes: db.recipes };
            }
            if (method === 'POST' && path === '/api/admin/config') {
                Object.assign(db.config, body.config || {});
                this.saveDB(db);
                return { ok: true, message: 'Đã lưu thông số toàn cục!', config: db.config };
            }
            if (method === 'POST' && path === '/api/admin/plants') {
                const code = String(body.code || '').trim().toLowerCase();
                const obj = { code, name: body.name, category: body.category || 'flower', color: body.color || '#e63946', accent: body.accent || '#ff8fa3', unlock_level: Number(body.unlock_level || 1), seed_price: Number(body.seed_price || 20), grow_time: Number(body.grow_time || 30), harvest_yield: Number(body.harvest_yield || 2), sell_price: Number(body.sell_price || 30), exp_reward: Number(body.exp_reward || 10), description: body.description || '' };
                const idx = db.plants.findIndex(x => x.code === code);
                if (idx >= 0) db.plants[idx] = obj; else db.plants.push(obj);
                this.saveDB(db);
                return { ok: true, message: `Đã lưu cây trồng: ${obj.name}!` };
            }
            if (method === 'DELETE' && path === '/api/admin/plants') {
                db.plants = db.plants.filter(x => x.code !== body.code); this.saveDB(db); return { ok: true };
            }
            if (method === 'POST' && path === '/api/admin/pots') {
                const code = String(body.code || '').trim().toLowerCase();
                const obj = { code, name: body.name, tier: body.tier || 'common', color: body.color || '#c96f43', accent: body.accent || '#e8986b', unlock_level: Number(body.unlock_level || 1), price_gold: Number(body.price_gold || 100), price_diamonds: Number(body.price_diamonds || 0), speed_bonus: Number(body.speed_bonus || 0), exp_bonus: Number(body.exp_bonus || 0), gold_bonus: Number(body.gold_bonus || 0), bug_bonus: Number(body.bug_bonus || 0), description: body.description || '' };
                const idx = db.pots.findIndex(x => x.code === code);
                if (idx >= 0) db.pots[idx] = obj; else db.pots.push(obj);
                this.saveDB(db);
                return { ok: true, message: `Đã lưu chậu cây: ${obj.name}!` };
            }
            if (method === 'DELETE' && path === '/api/admin/pots') {
                db.pots = db.pots.filter(x => x.code !== body.code); this.saveDB(db); return { ok: true };
            }
            if (method === 'POST' && path === '/api/admin/machines') {
                const code = String(body.code || '').trim().toLowerCase();
                const obj = { code, name: body.name, color: body.color || '#ff9f1c', accent: body.accent || '#ffbf69', unlock_level: Number(body.unlock_level || 2), build_cost: Number(body.build_cost || 400), description: body.description || '' };
                const idx = db.machines.findIndex(x => x.code === code);
                if (idx >= 0) db.machines[idx] = obj; else db.machines.push(obj);
                this.saveDB(db);
                return { ok: true, message: `Đã lưu máy: ${obj.name}!` };
            }
            if (method === 'DELETE' && path === '/api/admin/machines') {
                db.machines = db.machines.filter(x => x.code !== body.code); this.saveDB(db); return { ok: true };
            }
            if (method === 'POST' && path === '/api/admin/recipes') {
                const code = String(body.code || '').trim().toLowerCase();
                const obj = { code, machine_code: body.machine_code, name: body.name, color: body.color || '#ff4d6d', ingredients: body.ingredients, craft_time: Number(body.craft_time || 40), sell_price: Number(body.sell_price || 150), exp_reward: Number(body.exp_reward || 35) };
                const idx = db.recipes.findIndex(x => x.code === code);
                if (idx >= 0) db.recipes[idx] = obj; else db.recipes.push(obj);
                this.saveDB(db);
                return { ok: true, message: `Đã lưu công thức: ${obj.name}!` };
            }
            if (method === 'DELETE' && path === '/api/admin/recipes') {
                db.recipes = db.recipes.filter(x => x.code !== body.code); this.saveDB(db); return { ok: true };
            }
            if (method === 'POST' && path === '/api/admin/users/update') {
                const tu = db.users.find(x => x.id === Number(body.user_id));
                if (!tu) fail('Không tìm thấy tài khoản');
                tu.display_name = body.display_name ?? tu.display_name;
                tu.role = body.role === 'admin' ? 'admin' : 'player';
                tu.is_banned = !!body.is_banned;
                tu.level = Math.max(1, Number(body.level ?? tu.level));
                tu.gold = Math.max(0, Number(body.gold ?? tu.gold));
                tu.diamonds = Math.max(0, Number(body.diamonds ?? tu.diamonds));
                const nf = Math.max(1, Math.min(200, Number(body.floors_unlocked ?? tu.floors_unlocked)));
                for (let fl = tu.floors_unlocked; fl < nf; fl++) {
                    for (let sl = 0; sl < Number(cfg.slots_per_floor || 6); sl++) {
                        db.garden_slots.push({ id: this._id(db), user_id: tu.id, floor_index: fl, slot_index: sl, pot_code: null, pot_level: 0, plant_code: null, planted_at: null, grow_duration: null, watered: 0, has_bug: 0, bug_type: null });
                    }
                }
                tu.floors_unlocked = nf;
                this.saveDB(db);
                return { ok: true, message: `Đã cập nhật tài khoản ${tu.username}!` };
            }
            if (method === 'POST' && path === '/api/admin/users/grant-item') {
                this._addInv(db, Number(body.user_id), body.item_type, body.item_code, Math.max(1, Number(body.quantity || 1)));
                this.saveDB(db);
                return { ok: true, message: 'Đã tặng vật phẩm thành công!' };
            }
            if (method === 'POST' && path === '/api/admin/users/delete') {
                const targetId = Number(body.user_id || 0);
                const targetUsername = String(body.username || '').trim().toLowerCase();
                const safeFilter = (arr, fn) => (Array.isArray(arr) ? arr : []).filter(fn);
                const usersArr = Array.isArray(db.users) ? db.users : [];
                const tu = usersArr.find(x => x && ((targetId && x.id === targetId) || (targetUsername && String(x.username || '').toLowerCase() === targetUsername)));
                if (tu) {
                    if (tu.username === 'admin' || tu.role === 'admin') {
                        fail('Không thể xóa tài khoản Admin!');
                    }
                    db.users = safeFilter(db.users, x => x && x.id !== tu.id);
                    db.garden_slots = safeFilter(db.garden_slots, x => x && x.user_id !== tu.id);
                    db.inventory = safeFilter(db.inventory, x => x && x.user_id !== tu.id);
                    db.user_machines = safeFilter(db.user_machines, x => x && x.user_id !== tu.id);
                    db.orders = safeFilter(db.orders, x => x && x.user_id !== tu.id);
                    db.market = safeFilter(db.market, x => x && x.seller_id !== tu.id);
                    db.daily_quests = safeFilter(db.daily_quests, x => x && x.user_id !== tu.id);
                    db.friend_helps = safeFilter(db.friend_helps, x => x && x.user_id !== tu.id);
                    this.saveDB(db);
                }
                return { ok: true, message: `Đã xóa tài khoản ${targetUsername || tu?.username || ''}!` };
            }
        }

        fail('Không tìm thấy API');
    }
};
