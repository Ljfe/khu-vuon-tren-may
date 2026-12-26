// Full Admin Panel for Khu Vuon Tren May
const AdminUI = {
    data: null,
    activeTab: 'config',

    async open() {
        if (Game.state?.user?.role !== 'admin') {
            Game.toast('Chỉ tài khoản Admin mới có quyền truy cập!', 'error');
            return;
        }
        SoundFX.playClick();
        document.getElementById('admin-overlay').classList.remove('hidden');
        if (typeof Game !== 'undefined' && Game.updatePausedClass) Game.updatePausedClass();
        await this.reload();
    },

    async close() {
        document.getElementById('admin-overlay').classList.add('hidden');
        if (typeof Game !== 'undefined' && Game.updatePausedClass) Game.updatePausedClass();
        await Game.refreshState(true);
    },

    async reload() {
        try {
            const [overview, cloudGardens, cloudAccounts, pendingAccounts] = await Promise.all([
                API.get('/api/admin/overview'),
                (window.CloudSync && CloudSync.ready) ? CloudSync.listAllGardensFull().catch(() => []) : Promise.resolve([]),
                (window.CloudSync && CloudSync.ready) ? CloudSync.listAllAccounts().catch(() => ({})) : Promise.resolve({}),
                (window.CloudSync && CloudSync.ready) ? CloudSync.listPendingAccounts().catch(() => []) : Promise.resolve([]),
            ]);
            this.data = overview;
            this.cloudGardens = Array.isArray(cloudGardens) ? cloudGardens : [];
            this.cloudAccounts = cloudAccounts || {};
            this.pendingAccounts = Array.isArray(pendingAccounts) ? pendingAccounts : [];
            if (typeof Game !== 'undefined') {
                Game.cloudFriends = this.cloudGardens.filter(g => g && !g.is_banned);
            }
            this.unifiedUsers = this._buildUnifiedUsers();
            // Show pending count badge on the Users tab button if > 0
            const usersTabBtn = document.querySelector('.admin-tab[data-atab="users"]');
            if (usersTabBtn) {
                const cnt = this.pendingAccounts.length;
                usersTabBtn.innerHTML = cnt > 0
                    ? `👥 Tài Khoản Người Chơi <span style="background:#ef4444;color:#fff;padding:1px 6px;border-radius:999px;font-size:11px;margin-left:4px;">${cnt}</span>`
                    : `👥 Tài Khoản Người Chơi`;
            }
            this.renderTab();
        } catch (e) {
            Game.toast(e.message, 'error');
        }
    },

    _buildUnifiedUsers() {
        const localUsers = this.data?.users || [];
        const accountsByGid = {};
        for (const [uname, acc] of Object.entries(this.cloudAccounts || {})) {
            if (acc && acc.gardenId) {
                accountsByGid[String(acc.gardenId).toUpperCase()] = { username: uname, ...acc };
            }
        }
        const localByUsername = {};
        for (const lu of localUsers) {
            localByUsername[String(lu.username || '').toLowerCase()] = lu;
        }

        const list = [];
        const matchedLocalIds = new Set();

        // 1. All Firebase Cloud gardens (100% synced with Friends List & Leaderboard!)
        for (const g of (this.cloudGardens || [])) {
            const gid = String(g.gardenId || '').toUpperCase();
            const acc = accountsByGid[gid];
            const uname = String(acc?.username || g.username || '').toLowerCase();
            const localMatch = uname ? localByUsername[uname] : null;
            if (localMatch) matchedLocalIds.add(localMatch.id);
            const role = (uname === 'admin' || acc?.role === 'admin' || g.role === 'admin' || localMatch?.role === 'admin') ? 'admin' : 'player';
            list.push({
                rowKey: `cloud_${gid}`,
                gardenId: gid,
                localId: localMatch?.id || null,
                username: uname || '(Chơi nhanh)',
                rawUsername: uname,
                display_name: g.displayName || localMatch?.display_name || 'Nhà Vườn',
                role,
                level: g.level || localMatch?.level || 1,
                gold: g.gold ?? localMatch?.gold ?? 0,
                diamonds: g.diamonds ?? localMatch?.diamonds ?? 0,
                floors_unlocked: g.floors_unlocked || localMatch?.floors_unlocked || 2,
                is_banned: !!(g.is_banned || localMatch?.is_banned),
                source: 'cloud',
            });
        }

        // 2. Only fall back to local-only accounts when Firebase Cloud is offline/unavailable (no mock local accounts mixed into Cloud!)
        if (!(window.CloudSync && CloudSync.ready)) {
            for (const lu of localUsers) {
                if (matchedLocalIds.has(lu.id)) continue;
                list.push({
                    rowKey: `local_${lu.id}`,
                    gardenId: '',
                    localId: lu.id,
                    username: lu.username,
                    rawUsername: String(lu.username || '').toLowerCase(),
                    display_name: lu.display_name,
                    role: lu.role === 'admin' ? 'admin' : 'player',
                    level: lu.level || 1,
                    gold: lu.gold ?? 0,
                    diamonds: lu.diamonds ?? 0,
                    floors_unlocked: lu.floors_unlocked || 2,
                    is_banned: !!lu.is_banned,
                    source: 'local',
                });
            }
        }

        // Sort: admin first, then highest level
        list.sort((a, b) => (b.role === 'admin' ? 1 : 0) - (a.role === 'admin' ? 1 : 0) || (b.level || 1) - (a.level || 1));
        return list;
    },

    switchTab(tab) {
        this.activeTab = tab;
        document.querySelectorAll('.admin-tab').forEach(b => b.classList.toggle('active', b.dataset.atab === tab));
        this.renderTab();
    },

    renderTab() {
        const el = document.getElementById('admin-content');
        if (!this.data) return;
        if (this.activeTab === 'config') el.innerHTML = this.renderConfigTab();
        else if (this.activeTab === 'plants') el.innerHTML = this.renderPlantsTab();
        else if (this.activeTab === 'pots') el.innerHTML = this.renderPotsTab();
        else if (this.activeTab === 'machines') el.innerHTML = this.renderMachinesTab();
        else if (this.activeTab === 'users') el.innerHTML = this.renderUsersTab();
    },

    // ---- 1. GLOBAL CONFIG ----
    renderConfigTab() {
        const labels = {
            starting_gold: 'Vàng khởi đầu tài khoản mới',
            starting_diamonds: 'Kim cương khởi đầu',
            starting_floors: 'Số tầng mây khởi đầu',
            max_floors: 'Số tầng mây tối đa',
            global_grow_speed_multiplier: 'Hệ số tốc độ lớn toàn server (1.0 = chuẩn, 2.0 = nhanh x2)',
            exp_multiplier: 'Hệ số EXP toàn server',
            gold_multiplier: 'Hệ số Vàng toàn server',
            bug_spawn_chance: 'Tỉ lệ xuất hiện bọ/bướm (0.0 - 1.0)',
            bug_gold_reward: 'Vàng thưởng khi bắt bọ',
            bug_exp_reward: 'EXP thưởng khi bắt bọ',
            floor_unlock_base_gold: 'Giá vàng mở tầng mây cơ bản (Tầng <= 8)',
            floor_unlock_gold_step: 'Giá vàng tăng mỗi tầng (Tầng <= 8)',
            floor_unlock_growth_rate: 'Hệ số tăng giá mở tầng vô hạn (mặc định 1.35)',
            floor_unlock_level_step: 'Cấp yêu cầu tăng mỗi tầng',
            level_exp_exponent: 'Hệ số mũ EXP lên cấp vô hạn (mặc định 1.45)',
            warehouse_base_capacity: 'Sức chứa kho khởi đầu',
            warehouse_upgrade_cost: 'Giá vàng nâng cấp kho',
            warehouse_upgrade_step: 'Số ô tăng mỗi lần nâng kho',
            pot_upgrade_base_cost: 'Giá vàng cường hóa chậu cơ bản',
            pot_upgrade_base_rate: 'Tỉ lệ cường hóa chậu cơ bản (%)',
            pot_upgrade_max_level: 'Cấp cường hóa chậu tối đa',
            daily_gold_reward: 'Vàng điểm danh hằng ngày',
            daily_diamond_reward: 'Kim cương điểm danh hằng ngày',
            wheel_spin_cost_gold: 'Giá vàng mỗi lượt Vòng Quay',
            water_speedup_percent: 'Tưới nước giảm thời gian (%)',
            fertilizer_price_gold: 'Giá Phân Bón (Vàng)',
            fertilizer_speedup_percent: 'Phân Bón giảm thời gian (%)',
            upgrade_stone_price_gold: 'Giá Đá Nâng Cấp (Vàng)',
            lucky_charm_price_diamonds: 'Giá Cỏ 4 Lá (Kim Cương)',
        };
        const cfg = this.data.config;
        return `
        <div class="admin-section">
            <h3>⚙️ Thông Số Toàn Cục (Áp dụng ngay lập tức không cần khởi động lại server)</h3>
            <form id="admin-config-form" onsubmit="AdminUI.saveConfig(event)">
                <div class="admin-form-grid">
                    ${Object.keys(labels).map(k => `
                        <label>
                            <span>${labels[k]}</span>
                            <input type="number" step="any" name="${k}" value="${cfg[k] ?? 0}" />
                        </label>
                    `).join('')}
                </div>
                <button type="submit" class="btn-glossy btn-purple">💾 Lưu Tất Cả Thông Số</button>
            </form>
        </div>`;
    },

    async saveConfig(e) {
        e.preventDefault();
        const fd = new FormData(e.target);
        const config = {};
        for (const [k, v] of fd.entries()) {
            const num = Number(v);
            config[k] = Number.isNaN(num) ? v : num;
        }
        try {
            const res = await API.post('/api/admin/config', { config });
            SoundFX.playCoin();
            Game.toast(res.message);
            await this.reload();
        } catch (err) { Game.toast(err.message, 'error'); }
    },

    // ---- 2. PLANTS ----
    renderPlantsTab() {
        return `
        <div class="admin-section">
            <h3>➕ Thêm Mới hoặc Sửa Cây Trồng (Nhập cùng mã code để cập nhật)</h3>
            <form id="admin-plant-form" onsubmit="AdminUI.savePlant(event)">
                <div class="admin-form-grid">
                    <label><span>Mã code (vd: blue_rose)</span><input name="code" required placeholder="blue_rose" /></label>
                    <label><span>Tên hiển thị</span><input name="name" required placeholder="Hoa Hồng Xanh" /></label>
                    <label><span>Phân loại</span>
                        <select name="category">
                            <option value="flower">Hoa (flower)</option>
                            <option value="legendary">Cây Phép Thuật / Quý Hiếm (legendary)</option>
                            <option value="fruit">Trái cây (fruit)</option>
                            <option value="crop">Nông sản (crop)</option>
                        </select>
                    </label>
                    <label><span>Màu chính</span><input type="color" name="color" value="#3b82f6" /></label>
                    <label><span>Màu phụ</span><input type="color" name="accent" value="#93c5fd" /></label>
                    <label><span>Cấp mở khóa</span><input type="number" name="unlock_level" value="1" min="1" /></label>
                    <label><span>Giá hạt giống (<img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />)</span><input type="number" name="seed_price" value="50" min="1" /></label>
                    <label><span>Thời gian lớn (giây)</span><input type="number" name="grow_time" value="40" min="5" /></label>
                    <label><span>Sản lượng thu</span><input type="number" name="harvest_yield" value="2" min="1" /></label>
                    <label><span>Giá bán 1 sản phẩm (<img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />)</span><input type="number" name="sell_price" value="75" min="1" /></label>
                    <label><span>EXP thưởng</span><input type="number" name="exp_reward" value="25" min="1" /></label>
                    <label><span>Mô tả</span><input name="description" placeholder="Loài hoa quý hiếm..." /></label>
                </div>
                <button type="submit" class="btn-glossy btn-green btn-sm">💾 Lưu Cây Trồng</button>
            </form>
        </div>
        <div class="admin-section">
            <h3>🌸 Danh Sách Cây Trồng (${this.data.plants.length})</h3>
            <div class="admin-table-wrap">
                <table class="admin-table">
                    <thead><tr><th>Hình</th><th>Mã</th><th>Tên</th><th>Cấp</th><th>Giá Hạt</th><th>Giây Lớn</th><th>Thu</th><th>Giá Bán</th><th>EXP</th><th>Thao Tác</th></tr></thead>
                    <tbody>
                        ${this.data.plants.map(p => `
                        <tr>
                            <td>${Sprites.plant(p, 3, 34)}</td>
                            <td><code>${p.code}</code></td>
                            <td><strong>${p.name}</strong></td>
                            <td>${p.unlock_level}</td>
                            <td><img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />${p.seed_price}</td>
                            <td>${p.grow_time}s</td>
                            <td>x${p.harvest_yield}</td>
                            <td><img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />${p.sell_price}</td>
                            <td>+${p.exp_reward}</td>
                            <td>
                                <button class="btn-glossy btn-blue btn-xs" onclick='AdminUI.fillPlant(${JSON.stringify(p).replace(/'/g, "&#39;")})'>Sửa</button>
                                <button class="btn-glossy btn-red btn-xs" onclick="AdminUI.deleteItem('plants','${p.code}')">Xóa</button>
                            </td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>
        </div>`;
    },

    fillPlant(p) {
        const f = document.getElementById('admin-plant-form');
        if (!f) return;
        for (const k of ['code', 'name', 'category', 'color', 'accent', 'unlock_level', 'seed_price', 'grow_time', 'harvest_yield', 'sell_price', 'exp_reward', 'description']) {
            if (f.elements[k]) f.elements[k].value = p[k] ?? '';
        }
        f.scrollIntoView({ behavior: 'smooth' });
    },

    async savePlant(e) {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.target).entries());
        try {
            const res = await API.post('/api/admin/plants', body);
            SoundFX.playCoin();
            Game.toast(res.message);
            await this.reload();
        } catch (err) { Game.toast(err.message, 'error'); }
    },

    // ---- 3. POTS ----
    renderPotsTab() {
        return `
        <div class="admin-section">
            <h3>➕ Thêm Mới hoặc Sửa Chậu Cây</h3>
            <form id="admin-pot-form" onsubmit="AdminUI.savePot(event)">
                <div class="admin-form-grid">
                    <label><span>Mã code</span><input name="code" required placeholder="phoenix_pot" /></label>
                    <label><span>Tên chậu</span><input name="name" required placeholder="Chậu Phượng Hoàng" /></label>
                    <label><span>Độ hiếm (tier)</span>
                        <select name="tier">
                            <option value="common">Common (Cơ bản)</option>
                            <option value="uncommon">Uncommon</option>
                            <option value="rare">Rare (Đá quý)</option>
                            <option value="star">Star (Bộ Chậu Sao)</option>
                            <option value="epic">Epic</option>
                            <option value="zodiac">Zodiac (Hoàng Đạo)</option>
                            <option value="festival">Festival (Lễ Hội)</option>
                            <option value="vip">VIP (Đúc Đặc Biệt)</option>
                            <option value="legendary">Legendary (Thần Thoại)</option>
                        </select>
                    </label>
                    <label><span>Màu chính</span><input type="color" name="color" value="#f97316" /></label>
                    <label><span>Màu viền</span><input type="color" name="accent" value="#fde047" /></label>
                    <label><span>Cấp mở khóa</span><input type="number" name="unlock_level" value="1" min="1" /></label>
                    <label><span>Giá Vàng (<img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />)</span><input type="number" name="price_gold" value="500" min="0" /></label>
                    <label><span>Giá Kim Cương (💎)</span><input type="number" name="price_diamonds" value="0" min="0" /></label>
                    <label><span>+Tốc độ lớn (%)</span><input type="number" name="speed_bonus" value="15" min="0" /></label>
                    <label><span>+EXP (%)</span><input type="number" name="exp_bonus" value="15" min="0" /></label>
                    <label><span>+Vàng (%)</span><input type="number" name="gold_bonus" value="15" min="0" /></label>
                    <label><span>+Tỉ lệ Bọ (%)</span><input type="number" name="bug_bonus" value="10" min="0" /></label>
                    <label><span>Mô tả</span><input name="description" placeholder="Chậu quý hiếm..." /></label>
                </div>
                <button type="submit" class="btn-glossy btn-green btn-sm">💾 Lưu Chậu Cây</button>
            </form>
        </div>
        <div class="admin-section">
            <h3><img src="assets/sprites/pot_royal_gold.png?v=202612261606" alt="" class="ui-inline-icon" /> Danh Sách Chậu Cây (${this.data.pots.length})</h3>
            <div class="admin-table-wrap">
                <table class="admin-table">
                    <thead><tr><th>Hình</th><th>Mã</th><th>Tên</th><th>Hạng</th><th>Cấp</th><th>Giá</th><th>Buff</th><th>Thao Tác</th></tr></thead>
                    <tbody>
                        ${[...this.data.pots].sort((a, b) => {
                            const ad = Number(a.price_diamonds) > 0 ? 1 : 0;
                            const bd = Number(b.price_diamonds) > 0 ? 1 : 0;
                            if (ad !== bd) return ad - bd;
                            return (Number(a.speed_bonus || 0) - Number(b.speed_bonus || 0)) || (Number(a.price_gold || 0) - Number(b.price_gold || 0));
                        }).map(p => `
                        <tr>
                            <td>${Sprites.pot(p, 0, 36)}</td>
                            <td><code>${p.code}</code></td>
                            <td><strong>${p.name}</strong></td>
                            <td>${p.tier}</td>
                            <td>${p.unlock_level}</td>
                            <td>${p.price_diamonds > 0 ? `💎${p.price_diamonds}` : `<img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />${p.price_gold}`}</td>
                            <td>⚡+${p.speed_bonus}% ⭐+${p.exp_bonus}% <img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />+${p.gold_bonus}%</td>
                            <td>
                                <button class="btn-glossy btn-blue btn-xs" onclick='AdminUI.fillPot(${JSON.stringify(p).replace(/'/g, "&#39;")})'>Sửa</button>
                                <button class="btn-glossy btn-red btn-xs" onclick="AdminUI.deleteItem('pots','${p.code}')">Xóa</button>
                            </td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>
        </div>`;
    },

    fillPot(p) {
        const f = document.getElementById('admin-pot-form');
        if (!f) return;
        for (const k of ['code', 'name', 'tier', 'color', 'accent', 'unlock_level', 'price_gold', 'price_diamonds', 'speed_bonus', 'exp_bonus', 'gold_bonus', 'bug_bonus', 'description']) {
            if (f.elements[k]) f.elements[k].value = p[k] ?? '';
        }
        f.scrollIntoView({ behavior: 'smooth' });
    },

    async savePot(e) {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.target).entries());
        try {
            const res = await API.post('/api/admin/pots', body);
            SoundFX.playCoin();
            Game.toast(res.message);
            await this.reload();
        } catch (err) { Game.toast(err.message, 'error'); }
    },

    // ---- 4. MACHINES & RECIPES ----
    renderMachinesTab() {
        return `
        <div class="admin-section">
            <h3>🏭 Thêm / Sửa Máy Chế Biến</h3>
            <form id="admin-machine-form" onsubmit="AdminUI.saveMachine(event)">
                <div class="admin-form-grid">
                    <label><span>Mã máy</span><input name="code" required placeholder="candy_maker" /></label>
                    <label><span>Tên máy</span><input name="name" required placeholder="Máy Làm Kẹo Mây" /></label>
                    <label><span>Màu chính</span><input type="color" name="color" value="#ec4899" /></label>
                    <label><span>Màu phụ</span><input type="color" name="accent" value="#fbcfe8" /></label>
                    <label><span>Cấp mở khóa</span><input type="number" name="unlock_level" value="3" min="1" /></label>
                    <label><span>Chi phí xây (<img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />)</span><input type="number" name="build_cost" value="800" min="0" /></label>
                    <label><span>Mô tả</span><input name="description" placeholder="Chế tạo kẹo ngọt..." /></label>
                </div>
                <button type="submit" class="btn-glossy btn-green btn-sm">💾 Lưu Máy</button>
            </form>
        </div>

        <div class="admin-section">
            <h3>🧪 Thêm / Sửa Công Thức Chế Biến</h3>
            <form id="admin-recipe-form" onsubmit="AdminUI.saveRecipe(event)">
                <div class="admin-form-grid">
                    <label><span>Mã công thức</span><input name="code" required placeholder="rose_candy" /></label>
                    <label><span>Thuộc máy</span>
                        <select name="machine_code">
                            ${this.data.machines.map(m => `<option value="${m.code}">${m.name} (${m.code})</option>`).join('')}
                        </select>
                    </label>
                    <label><span>Tên sản phẩm</span><input name="name" required placeholder="Kẹo Hoa Hồng" /></label>
                    <label><span>Màu hiển thị</span><input type="color" name="color" value="#f43f5e" /></label>
                    <label><span>Nguyên liệu (JSON: {"rose":2})</span><input name="ingredients" required value='{"rose":2,"cotton":1}' /></label>
                    <label><span>Thời gian (giây)</span><input type="number" name="craft_time" value="45" min="5" /></label>
                    <label><span>Giá bán (<img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />)</span><input type="number" name="sell_price" value="220" min="1" /></label>
                    <label><span>EXP thưởng</span><input type="number" name="exp_reward" value="50" min="1" /></label>
                </div>
                <button type="submit" class="btn-glossy btn-amber btn-sm">💾 Lưu Công Thức</button>
            </form>
        </div>

        <div class="admin-section">
            <h3>📋 Danh Sách Công Thức Hiện Có (${this.data.recipes.length})</h3>
            <div class="admin-table-wrap">
                <table class="admin-table">
                    <thead><tr><th>Mã</th><th>Máy</th><th>Tên</th><th>Nguyên Liệu</th><th>Giây</th><th>Giá Bán</th><th>EXP</th><th>Xóa</th></tr></thead>
                    <tbody>
                        ${this.data.recipes.map(r => `
                        <tr>
                            <td><code>${r.code}</code></td>
                            <td>${r.machine_code}</td>
                            <td><strong>${r.name}</strong></td>
                            <td><code>${JSON.stringify(r.ingredients)}</code></td>
                            <td>${r.craft_time}s</td>
                            <td><img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />${r.sell_price}</td>
                            <td>+${r.exp_reward}</td>
                            <td><button class="btn-glossy btn-red btn-xs" onclick="AdminUI.deleteItem('recipes','${r.code}')">Xóa</button></td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>
        </div>`;
    },

    async saveMachine(e) {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.target).entries());
        try {
            const res = await API.post('/api/admin/machines', body);
            SoundFX.playCoin();
            Game.toast(res.message);
            await this.reload();
        } catch (err) { Game.toast(err.message, 'error'); }
    },

    async saveRecipe(e) {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.target).entries());
        try {
            body.ingredients = JSON.parse(body.ingredients);
        } catch {
            Game.toast('Nguyên liệu phải là JSON hợp lệ, ví dụ: {"rose":2,"daisy":1}', 'error');
            return;
        }
        try {
            const res = await API.post('/api/admin/recipes', body);
            SoundFX.playCoin();
            Game.toast(res.message);
            await this.reload();
        } catch (err) { Game.toast(err.message, 'error'); }
    },

    async deleteItem(endpoint, code) {
        if (!confirm(`Bạn có chắc muốn xóa "${code}" không?`)) return;
        try {
            await API.del(`/api/admin/${endpoint}`, { code });
            SoundFX.playClick();
            Game.toast(`Đã xóa ${code}!`);
            await this.reload();
        } catch (err) { Game.toast(err.message, 'error'); }
    },

    // ---- 5. USERS (100% Synced with Firebase Friends & Leaderboard + Anti-Spam Approval!) ----
    renderUsersTab() {
        const users = this.unifiedUsers || this._buildUnifiedUsers();
        const pending = this.pendingAccounts || [];
        const isRootAdmin = (Game.state?.user?.role === 'admin');
        const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
        const fmtTime = (ms) => {
            if (!ms) return '';
            const d = new Date(ms);
            return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
        };
        return `
        <div class="admin-section" style="border-color:${pending.length ? '#f59e0b' : '#e2e8f0'};background:${pending.length ? '#fffbeb' : '#fff'};">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
                <h3 style="margin:0;color:${pending.length ? '#b45309' : '#4c1d95'};">🛡️ Yêu Cầu Duyệt Tài Khoản Chống Spam (${pending.length})</h3>
                <button class="btn-glossy btn-blue btn-xs" onclick="AdminUI.reload()">🔄 Kiểm Tra Mới</button>
            </div>
            ${pending.length === 0
                ? `<p style="font-size:12.5px;color:#64748b;margin:0;">Hiện chưa có yêu cầu đăng ký nào đang chờ duyệt. (Mỗi thiết bị được tạo tối đa 2 tài khoản tự do; từ tài khoản thứ 3 trở đi sẽ vào hàng chờ này để Admin duyệt.)</p>`
                : `<div class="admin-table-wrap">
                    <table class="admin-table">
                        <thead><tr><th>Tài Khoản</th><th>Tên Nhà Vườn</th><th>Mã Thiết Bị</th><th>Thời Gian</th><th>Phê Duyệt</th></tr></thead>
                        <tbody>
                            ${pending.map(p => `
                            <tr>
                                <td><code>${esc(p.username)}</code></td>
                                <td><strong>${esc(p.displayName)}</strong></td>
                                <td><code>${esc(p.deviceId || '')}</code></td>
                                <td>${fmtTime(p.requestedAt)}</td>
                                <td style="white-space:nowrap;">
                                    <button class="btn-glossy btn-green btn-xs" onclick="AdminUI.approvePending('${esc(p.username)}')">✅ Duyệt</button>
                                    <button class="btn-glossy btn-red btn-xs" onclick="AdminUI.rejectPending('${esc(p.username)}')">❌ Từ chối</button>
                                </td>
                            </tr>`).join('')}
                        </tbody>
                    </table>
                </div>`
            }
        </div>

        <div class="admin-section">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
                <h3 style="margin:0;">🎁 Tặng Vật Phẩm Cho Người Chơi</h3>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="btn-glossy btn-gold btn-xs" onclick="AdminUI.unlockAllPetsForSelf()">🐾 Mở Khóa 12 Thú Cưng Cho Bản Thân</button>
                    <button type="button" class="btn-glossy ${this.data.config?.pets_event_sale ? 'btn-green' : 'btn-cloud'} btn-xs" onclick="AdminUI.togglePetsEventSale()">
                        ${this.data.config?.pets_event_sale ? '🎉 Sự Kiện Bán 12 Thú Cưng: ĐANG MỞ' : '👑 12 Thú Cưng: ĐANG KHÓA LIMITED'}
                    </button>
                </div>
            </div>
            <form id="admin-grant-form" onsubmit="AdminUI.grantItem(event)">
                <div class="admin-form-grid">
                    <label><span>🔍 Lọc nhanh người nhận (Tên / Mã ID / TK)</span>
                        <input type="text" id="admin-grant-user-search" placeholder="Gõ tên, tài khoản hoặc mã ID..." value="${esc(this.grantUserSearch || '')}" oninput="AdminUI.onGrantUserSearch(this.value)" />
                    </label>
                    <label><span>Người chơi nhận quà (${users.length} nhà vườn)</span>
                        <select name="recipient_key" id="admin-grant-user">
                            ${this.renderGrantUserOptions()}
                        </select>
                    </label>
                    <label><span>Loại vật phẩm</span>
                        <select name="item_type" id="admin-grant-type" onchange="AdminUI.onGrantTypeChange(this.value)">
                            <option value="pot" ${(this.grantType || 'pot') === 'pot' ? 'selected' : ''}>🏺 Chậu Cây (${(this.data.pots || []).length})</option>
                            <option value="pet" ${this.grantType === 'pet' ? 'selected' : ''}>🐾 Thú Cưng 12 Con Giáp — LIMITED (12)</option>
                            <option value="pet_food" ${this.grantType === 'pet_food' ? 'selected' : ''}>🍖 Thức Ăn Linh Thú (3)</option>
                            <option value="decor" ${this.grantType === 'decor' ? 'selected' : ''}>🎀 Trang Trí Tầng Mây (4)</option>
                            <option value="crop" ${this.grantType === 'crop' ? 'selected' : ''}>🌸 Hạt Giống / Hoa & Nông Sản (${(this.data.plants || []).length})</option>
                            <option value="product" ${this.grantType === 'product' ? 'selected' : ''}>🍰 Thành Phẩm Chế Biến (${(this.data.recipes || []).length})</option>
                            <option value="special" ${this.grantType === 'special' ? 'selected' : ''}>✨ Nguyên Liệu Nâng Cấp & Hỗ Trợ (3)</option>
                            <option value="currency" ${this.grantType === 'currency' ? 'selected' : ''}>💰 Vàng / Kim Cương (2)</option>
                        </select>
                    </label>
                    <label><span>Số lượng mặc định / hàng loạt</span>
                        <div style="display:flex;gap:6px;align-items:center;">
                            <input type="number" name="quantity" id="admin-grant-qty" value="${this.grantType === 'currency' ? 1000 : 1}" min="1" style="flex:1;min-width:64px;" />
                            <button type="button" class="btn-glossy btn-cloud btn-xs" style="white-space:nowrap;flex-shrink:0;" onclick="AdminUI.applyBulkQtyToCart()" title="Áp dụng số lượng này cho tất cả món đang chọn">Áp dụng</button>
                        </div>
                    </label>
                    <label style="grid-column:1/-1;"><span>💌 Lời nhắn gửi kèm vào Hộp Thư (tùy chọn)</span>
                        <input type="text" name="custom_note" id="admin-grant-note" maxlength="120" placeholder="vd: Chúc bạn chơi Khu Vườn Trên Mây vui vẻ! 🎁" />
                    </label>
                </div>
                <input type="hidden" name="item_code" id="admin-grant-code" value="${esc(this.grantCode || 'dragon_legend')}" />
                <div class="admin-picker-wrap">
                    <div class="admin-picker-bar">
                        <strong style="font-size:12.5px;color:#475569;">🖱️ Tick chọn nhiều vật phẩm cần tặng (chuyển danh mục không mất món đã tick):</strong>
                        <input type="text" class="admin-picker-search" placeholder="🔍 Tìm nhanh theo tên hoặc mã..." value="${esc(this.grantSearch || '')}" oninput="AdminUI.onGrantSearch(this.value)" />
                    </div>
                    <div id="admin-picker-grid" class="admin-picker-grid">
                        ${this.renderGrantPickerCards()}
                    </div>
                    <div id="admin-pet-custom-box" class="admin-pet-custom-box ${this.grantType === 'pet' ? '' : 'hidden'}">
                        ${this.renderPetCustomInputs()}
                    </div>
                </div>
                <div class="admin-grant-footer" style="flex-direction:column;align-items:stretch;">
                    <div id="admin-selected-preview" class="admin-cart-tray">
                        ${this.renderSelectedGiftPreview()}
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:6px;">
                        <button type="button" class="btn-glossy btn-cloud btn-sm" onclick="AdminUI.clearGiftCart()">🗑️ Xóa hết chọn</button>
                        <button type="submit" id="btn-admin-send-gift" class="btn-glossy btn-purple btn-sm">🎁 Gửi Quà Ngay (${(this.giftCart || []).length} món)</button>
                    </div>
                </div>
            </form>
        </div>

        <div class="admin-section">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
                <h3 style="margin:0;">👥 Danh Sách Tài Khoản & Bạn Bè (${users.length})</h3>
                <button class="btn-glossy btn-blue btn-xs" onclick="AdminUI.reload()">🔄 Đồng Bộ Ngay</button>
            </div>
            <p style="font-size:12px;color:#64748b;margin:0 0 10px;">
                ☁️ Danh sách này đồng bộ trực tiếp với <strong>Danh Sách Bạn Bè</strong> & <strong>Bảng Xếp Hạng</strong> trên Firebase. Khi Admin sửa hoặc xóa tài khoản Player, danh sách Bạn Bè sẽ cập nhật ngay lập tức.
            </p>
            <div class="admin-table-wrap">
                <table class="admin-table">
                    <thead><tr><th>Mã Vườn</th><th>Tài Khoản</th><th>Tên Nhà Vườn</th><th>Quyền</th><th>Cấp</th><th>Vàng</th><th>Kim Cương</th><th>Tầng Mây</th><th>Khóa</th><th>Thao Tác</th></tr></thead>
                    <tbody>
                        ${users.map(u => {
                            const isProtectedAdmin = (u.rawUsername === 'admin' || u.role === 'admin');
                            return `
                        <tr id="user-row-${u.rowKey}" data-gid="${esc(u.gardenId)}" data-local-id="${u.localId || ''}" data-raw-username="${esc(u.rawUsername)}">
                            <td><code>${u.gardenId ? '#' + esc(u.gardenId) : '#' + u.localId}</code></td>
                            <td><code>${esc(u.username)}</code></td>
                            <td><input type="text" data-f="display_name" value="${esc(u.display_name)}" style="width:120px;" /></td>
                            <td>
                                <select data-f="role" ${u.rawUsername === 'admin' ? 'disabled' : ''}>
                                    <option value="player" ${u.role === 'player' ? 'selected' : ''}>Player</option>
                                    <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
                                </select>
                            </td>
                            <td><input type="number" data-f="level" value="${u.level}" min="1" /></td>
                            <td><input type="number" data-f="gold" value="${u.gold}" min="0" /></td>
                            <td><input type="number" data-f="diamonds" value="${u.diamonds}" min="0" /></td>
                            <td><input type="number" data-f="floors_unlocked" value="${u.floors_unlocked}" min="1" max="200" /></td>
                            <td><input type="checkbox" data-f="is_banned" ${u.is_banned ? 'checked' : ''} ${u.rawUsername === 'admin' ? 'disabled' : ''} style="width:20px;" /></td>
                            <td style="white-space:nowrap;">
                                <button class="btn-glossy btn-green btn-xs" onclick="AdminUI.saveUser('${u.rowKey}')">💾 Lưu</button>
                                ${u.gardenId ? `<button class="btn-glossy btn-blue btn-xs" title="Sửa lỗi ô kẹt / dọn chậu ma trên Firebase" onclick="AdminUI.repairPlayerSlots('${esc(u.gardenId)}','${esc(u.display_name)}')">🔧 Sửa ô</button>` : ''}
                                ${isRootAdmin && !isProtectedAdmin ? `
                                    <button class="btn-glossy btn-red btn-xs" onclick="AdminUI.deleteUser('${esc(u.gardenId)}','${esc(u.rawUsername)}','${u.localId || ''}','${esc(u.display_name)}')">🗑️ Xóa</button>
                                ` : `<span style="font-size:11px;color:#7c3aed;font-weight:800;margin-left:4px;">👑 Gốc</span>`}
                            </td>
                        </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>`;
    },

    async repairPlayerSlots(gardenId, displayName) {
        if (!window.CloudSync || !CloudSync.ready) {
            Game.toast('Chưa kết nối được Firebase!', 'error');
            return;
        }
        try {
            const res = await CloudSync.repairGardenSlotsOnCloud(gardenId);
            SoundFX.playFanfare();
            Game.toast(res.repairedCount > 0
                ? `🔧 Đã sửa ${res.repairedCount} ô kẹt/chậu ma cho ${displayName} (#${gardenId})!`
                : `✅ Vườn ${displayName} (#${gardenId}) đã sạch đẹp (${res.totalSlots} ô hợp lệ, 0 ô kẹt)!`);
            await this.reload();
        } catch (err) {
            SoundFX.playError();
            Game.toast(err.message || 'Không thể sửa lỗi ô kẹt lúc này!', 'error');
        }
    },

    async saveUser(rowKey) {
        const row = document.getElementById(`user-row-${rowKey}`);
        if (!row) return;
        const gid = row.dataset.gid || '';
        const localId = Number(row.dataset.localId || 0);
        const rawUsername = row.dataset.rawUsername || '';
        const payload = { user_id: localId };
        row.querySelectorAll('[data-f]').forEach(inp => {
            const k = inp.dataset.f;
            payload[k] = inp.type === 'checkbox' ? inp.checked : (inp.type === 'number' ? Number(inp.value) : inp.value);
        });
        try {
            if (localId) {
                await API.post('/api/admin/users/update', payload);
            }
            if (gid && window.CloudSync && CloudSync.ready) {
                await CloudSync.adminUpdateGarden(gid, payload, rawUsername);
            }
            SoundFX.playCoin();
            Game.toast(`✅ Đã cập nhật & đồng bộ tài khoản ${payload.display_name || rawUsername}!`);
            await this.reload();
        } catch (err) { Game.toast(err.message, 'error'); }
    },

    async deleteUser(gardenId, rawUsername, localId, displayName) {
        if (Game.state?.user?.role !== 'admin') {
            Game.toast('Chỉ tài khoản Admin mới có quyền xóa tài khoản người chơi!', 'error');
            return;
        }
        if (String(rawUsername).toLowerCase() === 'admin') {
            Game.toast('Không thể xóa tài khoản Admin gốc!', 'error');
            return;
        }
        const label = `${displayName || rawUsername || gardenId}${gardenId ? ` (#${gardenId})` : ''}`;
        if (!confirm(`⚠️ Bạn có chắc muốn XÓA VĨNH VIỄN tài khoản người chơi "${label}" khỏi hệ thống & danh sách Bạn Bè không?`)) {
            return;
        }
        try {
            if (window.CloudSync && CloudSync.ready && (gardenId || rawUsername)) {
                await CloudSync.adminDeletePlayer(gardenId, rawUsername);
            }
            if (localId || rawUsername) {
                await API.post('/api/admin/users/delete', {
                    user_id: Number(localId || 0),
                    username: rawUsername || ''
                });
            }
            SoundFX.playClick();
            Game.toast(`🗑️ Đã xóa vĩnh viễn tài khoản ${label} và đồng bộ danh sách Bạn Bè!`);
            await this.reload();
        } catch (err) {
            SoundFX.playError();
            Game.toast(err.message, 'error');
        }
    },

    async approvePending(username) {
        try {
            const res = await CloudSync.approvePendingAccount(username);
            SoundFX.playLevelUp();
            Game.toast(`✅ Đã duyệt tài khoản "${username}" (Mã vườn #${res.gardenId})! Người chơi có thể đăng nhập ngay.`);
            await this.reload();
        } catch (err) {
            SoundFX.playError();
            Game.toast(err.message, 'error');
        }
    },

    async rejectPending(username) {
        if (!confirm(`Từ chối và xóa yêu cầu đăng ký của "${username}"?`)) return;
        try {
            await CloudSync.rejectPendingAccount(username);
            SoundFX.playClick();
            Game.toast(`❌ Đã từ chối yêu cầu đăng ký của "${username}".`);
            await this.reload();
        } catch (err) {
            SoundFX.playError();
            Game.toast(err.message, 'error');
        }
    },

    getGrantCatalog(type) {
        const t = type || this.grantType || 'pot';
        if (t === 'pot') {
            return (this.data?.pots || []).map(p => ({
                code: p.code,
                name: p.name,
                art: Sprites.pot(p, 0, 42),
                miniArt: Sprites.pot(p, 0, 26),
            }));
        }
        if (t === 'crop') {
            return (this.data?.plants || []).map(p => ({
                code: p.code,
                name: p.name,
                art: Sprites.plant(p, 3, 42),
                miniArt: Sprites.plant(p, 3, 26),
            }));
        }
        if (t === 'product') {
            return (this.data?.recipes || []).map(r => ({
                code: r.code,
                name: r.name,
                art: Sprites.itemIcon('product', r.code, this.data, 38),
                miniArt: Sprites.itemIcon('product', r.code, this.data, 24),
            }));
        }
        if (t === 'special') {
            if (t === 'pet_food') {
            return (window.PET_FOOD_CATALOG || []).map(f => ({
                code: f.code,
                name: f.name,
                art: `<img src="${f.img}" alt="${f.name}" style="width:42px;height:42px;object-fit:contain;" />`,
                miniArt: `<img src="${f.img}" alt="${f.name}" style="width:24px;height:24px;object-fit:contain;" />`,
            }));
        }
        if (t === 'pet') {
            return (window.PET_CATALOG || []).map(d => ({
                code: d.code,
                name: d.name,
                soundText: d.soundText || '',
                art: `<img src="${d.img}" alt="${d.name}" style="width:42px;height:42px;object-fit:contain;" />`,
                miniArt: `<img src="${d.img}" alt="${d.name}" style="width:24px;height:24px;object-fit:contain;" />`,
            }));
        }
        if (t === 'decor') {
            return (window.DECOR_CATALOG || []).map(d => ({
                code: d.code,
                name: d.name,
                art: `<img src="${d.img}" alt="${d.name}" style="width:40px;height:40px;object-fit:contain;" />`,
                miniArt: `<img src="${d.img}" alt="${d.name}" style="width:24px;height:24px;object-fit:contain;" />`,
            }));
        }
        return [
                { code: 'upgrade_stone', name: 'Đá Sao Nâng Cấp', art: Sprites.itemIcon('special', 'upgrade_stone', this.data, 38), miniArt: Sprites.itemIcon('special', 'upgrade_stone', this.data, 24) },
                { code: 'lucky_charm', name: 'Bụi Phép May Mắn', art: Sprites.itemIcon('special', 'lucky_charm', this.data, 38), miniArt: Sprites.itemIcon('special', 'lucky_charm', this.data, 24) },
                { code: 'fertilizer', name: 'Phân Bón Thần Kỳ', art: Sprites.itemIcon('special', 'fertilizer', this.data, 38), miniArt: Sprites.itemIcon('special', 'fertilizer', this.data, 24) },
            ];
        }
        if (t === 'pet_food') {
            return (window.PET_FOOD_CATALOG || []).map(f => ({
                code: f.code,
                name: f.name,
                art: `<img src="${f.img}" alt="${f.name}" style="width:42px;height:42px;object-fit:contain;" />`,
                miniArt: `<img src="${f.img}" alt="${f.name}" style="width:24px;height:24px;object-fit:contain;" />`,
            }));
        }
        if (t === 'pet') {
            return (window.PET_CATALOG || []).map(d => ({
                code: d.code,
                name: d.name,
                soundText: d.soundText || '',
                art: `<img src="${d.img}" alt="${d.name}" style="width:42px;height:42px;object-fit:contain;" />`,
                miniArt: `<img src="${d.img}" alt="${d.name}" style="width:24px;height:24px;object-fit:contain;" />`,
            }));
        }
        if (t === 'decor') {
            return (window.DECOR_CATALOG || []).map(d => ({
                code: d.code,
                name: d.name,
                art: `<img src="${d.img}" alt="${d.name}" style="width:40px;height:40px;object-fit:contain;" />`,
                miniArt: `<img src="${d.img}" alt="${d.name}" style="width:24px;height:24px;object-fit:contain;" />`,
            }));
        }
        return [
            { code: 'gold', name: 'Vàng', art: '<img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" style="width:36px;height:36px;object-fit:contain;" />', miniArt: '<img src="assets/ui/icon_gold.png?v=202612261606" alt="Vàng" class="gold-icon" />' },
            { code: 'diamonds', name: 'Kim Cương', art: '<span style="font-size:30px;">💎</span>', miniArt: '<span style="font-size:18px;">💎</span>' },
        ];
    },

    renderGrantPickerCards() {
        const curType = this.grantType || 'pot';
        const items = this.getGrantCatalog(curType);
        const q = (this.grantSearch || '').trim().toLowerCase();
        const filtered = q ? items.filter(it => it.name.toLowerCase().includes(q) || it.code.toLowerCase().includes(q)) : items;
        if (!this.giftCart) this.giftCart = [];
        if (filtered.length === 0) {
            return `<div style="grid-column:1/-1;text-align:center;padding:16px;color:#64748b;font-weight:700;">Không tìm thấy vật phẩm phù hợp.</div>`;
        }
        return filtered.map(it => {
            const key = `${curType}:${it.code}`;
            const inCart = this.giftCart.some(c => c.key === key);
            return `
            <div class="admin-pick-card ${inCart ? 'selected' : ''}" onclick="AdminUI.selectGrantItem('${it.code}')">
                <div class="admin-pick-art">${it.art}</div>
                <div class="admin-pick-name">${it.name}</div>
                <div class="admin-pick-code">${it.code}</div>
            </div>`;
        }).join('');
    },

    renderSelectedGiftPreview() {
        const cart = this.giftCart || [];
        if (cart.length === 0) {
            return `<span style="font-size:13px;font-weight:700;color:#64748b;">🛒 Giỏ quà đang trống — Hãy bấm tick chọn một hoặc nhiều vật phẩm ở lưới phía trên!</span>`;
        }
        return `<div class="admin-cart-chips">` + cart.map((c, idx) => `
            <div class="admin-cart-chip">
                <span class="acc-art">${c.miniArt}</span>
                <span class="acc-name">${c.itemType === 'pet' && c.customName ? c.customName : c.itemName}</span>
                ${c.itemType !== 'pet' && c.itemType !== 'decor' ? `
                <div class="acc-qty-ctrl">
                    <button type="button" onclick="AdminUI.stepCartQty(${idx}, -1)">−</button>
                    <input type="number" min="1" value="${c.amount}" onchange="AdminUI.setCartQty(${idx}, this.value)" />
                    <button type="button" onclick="AdminUI.stepCartQty(${idx}, 1)">+</button>
                </div>` : ''}
                <button type="button" class="acc-del" onclick="AdminUI.removeCartItem(${idx})" title="Bỏ chọn">×</button>
            </div>`).join('') + `</div>`;
    },

    _refreshGiftCartUI() {
        const grid = document.getElementById('admin-picker-grid');
        if (grid) grid.innerHTML = this.renderGrantPickerCards();
        const prev = document.getElementById('admin-selected-preview');
        if (prev) prev.innerHTML = this.renderSelectedGiftPreview();
        const sendBtn = document.getElementById('btn-admin-send-gift');
        if (sendBtn) sendBtn.textContent = `🎁 Gửi Quà Ngay (${(this.giftCart || []).length} món)`;
    },

    stepCartQty(idx, delta) {
        if (!this.giftCart || !this.giftCart[idx]) return;
        const step = this.giftCart[idx].itemType === 'currency' ? (delta * 100) : delta;
        this.giftCart[idx].amount = Math.max(1, (this.giftCart[idx].amount || 1) + step);
        this._refreshGiftCartUI();
    },

    setCartQty(idx, val) {
        if (!this.giftCart || !this.giftCart[idx]) return;
        this.giftCart[idx].amount = Math.max(1, parseInt(val || '1', 10) || 1);
        this._refreshGiftCartUI();
    },

    removeCartItem(idx) {
        if (!this.giftCart) return;
        this.giftCart.splice(idx, 1);
        SoundFX.playClick();
        this._refreshGiftCartUI();
    },

    clearGiftCart() {
        this.giftCart = [];
        SoundFX.playClick();
        this._refreshGiftCartUI();
    },

    applyBulkQtyToCart() {
        const qty = Math.max(1, parseInt(document.getElementById('admin-grant-qty')?.value || '1', 10) || 1);
        (this.giftCart || []).forEach(c => {
            if (c.itemType !== 'pet' && c.itemType !== 'decor') c.amount = qty;
        });
        SoundFX.playClick();
        this._refreshGiftCartUI();
        Game.toast(`✅ Đã đặt số lượng x${qty.toLocaleString('vi-VN')} cho toàn bộ giỏ quà!`, 'info');
    },

    onPetCustomInputChange() {
        if (!this.giftCart || !this.grantCode) return;
        const entry = this.giftCart.find(c => c.key === `pet:${this.grantCode}`);
        if (!entry) return;
        const nm = (document.getElementById('admin-pet-custom-name')?.value || '').trim();
        const sd = (document.getElementById('admin-pet-custom-sound')?.value || '').trim();
        if (nm) entry.customName = nm;
        if (sd) entry.customSound = sd;
        const prev = document.getElementById('admin-selected-preview');
        if (prev) prev.innerHTML = this.renderSelectedGiftPreview();
    },

    renderPetCustomInputs() {
        if (this.grantType !== 'pet') return '';
        const base = (window.PET_CATALOG || []).find(d => d.code === this.grantCode)
            || (window.PET_CATALOG || [])[0];
        const existing = (this.giftCart || []).find(c => c.key === `pet:${base?.code}`);
        const defName = existing?.customName || (base ? base.name : 'Hổ');
        const defSound = existing?.customSound || (base ? base.soundText : 'gừ gừ');
        const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        return `
            <div class="admin-form-grid" style="margin-top:8px;">
                <label><span>🏷️ Tên thú cưng tùy chỉnh (${esc(base?.name || '')})</span>
                    <input type="text" id="admin-pet-custom-name" name="pet_custom_name" maxlength="28" value="${esc(defName)}" oninput="AdminUI.onPetCustomInputChange()" placeholder="vd: Hổ Báo Cáo, Mèo Béo..." />
                </label>
                <label><span>💬 Tiếng kêu tùy chỉnh</span>
                    <input type="text" id="admin-pet-custom-sound" name="pet_custom_sound" maxlength="48" value="${esc(defSound)}" oninput="AdminUI.onPetCustomInputChange()" placeholder="vd: Trộm vào ta cắn!..." />
                </label>
            </div>`;
    },

    async unlockAllPetsForSelf() {
        if (typeof PetInventory === 'undefined') return;
        const owned = PetInventory.load();
        const haveSpecies = new Set(owned.map(p => p.speciesId));
        (window.PET_CATALOG || []).forEach(sp => {
            if (!haveSpecies.has(sp.speciesId)) {
                PetInventory.addInstance(sp.speciesId, sp.name, sp.soundText);
            }
        });
        if (window.CloudSync && Game.state) await CloudSync.pushNow(Game.state);
        SoundFX.playFanfare();
        Game.toast('👑 Đã mở khóa trọn bộ 12 Thú Cưng Con Giáp LIMITED vào Kho Thú Cưng của Admin!');
    },

    async togglePetsEventSale() {
        const nextVal = !Boolean(this.data?.config?.pets_event_sale);
        try {
            await API.post('/api/admin/config', { config: { pets_event_sale: nextVal } });
            await Game.refreshState(true);
            SoundFX.playCoin();
            Game.toast(nextVal
                ? '🎉 Đã BẬT sự kiện mở bán 12 Thú Cưng toàn server!'
                : '👑 Đã KHÓA lại 12 Thú Cưng về trạng thái LIMITED độc quyền!');
            await this.reload();
        } catch (err) {
            SoundFX.playError();
            Game.toast(err.message, 'error');
        }
    },

    onGrantTypeChange(newType) {
        this.grantType = newType;
        this.grantSearch = '';
        const items = this.getGrantCatalog(newType);
        this.grantCode = items[0]?.code || '';
        const codeEl = document.getElementById('admin-grant-code');
        if (codeEl) codeEl.value = this.grantCode;
        const qtyEl = document.getElementById('admin-grant-qty');
        if (qtyEl) qtyEl.value = newType === 'currency' ? 1000 : 1;
        const grid = document.getElementById('admin-picker-grid');
        if (grid) grid.innerHTML = this.renderGrantPickerCards();
        const prev = document.getElementById('admin-selected-preview');
        if (prev) prev.innerHTML = this.renderSelectedGiftPreview();
        const customBox = document.getElementById('admin-pet-custom-box');
        if (customBox) {
            customBox.classList.toggle('hidden', newType !== 'pet');
            customBox.innerHTML = this.renderPetCustomInputs();
        }
        const searchEl = document.querySelector('.admin-picker-search');
        if (searchEl) searchEl.value = '';
    },

    onGrantSearch(val) {
        this.grantSearch = val;
        const grid = document.getElementById('admin-picker-grid');
        if (grid) grid.innerHTML = this.renderGrantPickerCards();
    },

    selectGrantItem(code) {
        const curType = this.grantType || 'pot';
        this.grantCode = code;
        const codeEl = document.getElementById('admin-grant-code');
        if (codeEl) codeEl.value = code;
        if (!this.giftCart) this.giftCart = [];
        const key = `${curType}:${code}`;
        const existIdx = this.giftCart.findIndex(c => c.key === key);
        if (existIdx >= 0) {
            this.giftCart.splice(existIdx, 1);
        } else {
            const itemObj = this.getGrantCatalog(curType).find(x => x.code === code);
            if (itemObj) {
                const defaultQty = curType === 'currency'
                    ? Math.max(1, parseInt(document.getElementById('admin-grant-qty')?.value || '1000', 10) || 1000)
                    : (curType === 'pet' || curType === 'decor' ? 1 : Math.max(1, parseInt(document.getElementById('admin-grant-qty')?.value || '1', 10) || 1));
                this.giftCart.push({
                    key,
                    itemType: curType,
                    itemId: code,
                    itemName: itemObj.name,
                    amount: defaultQty,
                    miniArt: itemObj.miniArt,
                    customName: curType === 'pet' ? itemObj.name : '',
                    customSound: curType === 'pet' ? (itemObj.soundText || 'gâu gâu') : ''
                });
            }
        }
        this._refreshGiftCartUI();
        const customBox = document.getElementById('admin-pet-custom-box');
        if (customBox && curType === 'pet') {
            customBox.innerHTML = this.renderPetCustomInputs();
        }
        SoundFX.playClick();
    },

    renderGrantUserOptions() {
        const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        const all = this.unifiedUsers || this._buildUnifiedUsers();
        const q = (this.grantUserSearch || '').trim().toLowerCase();
        const filtered = q
            ? all.filter(u =>
                (u.display_name || '').toLowerCase().includes(q) ||
                (u.username || '').toLowerCase().includes(q) ||
                (u.gardenId || '').toLowerCase().includes(q) ||
                String(u.localId || '').includes(q))
            : all;
        if (filtered.length === 0) {
            return `<option value="">-- Không tìm thấy người chơi phù hợp --</option>`;
        }
        return filtered.map(u => {
            const idTag = u.gardenId ? `#${u.gardenId}` : `#L${u.localId}`;
            return `<option value="${esc(u.rowKey)}">${esc(idTag)} - ${esc(u.display_name)} (${esc(u.username)}) - Cấp ${u.level}</option>`;
        }).join('');
    },

    onGrantUserSearch(val) {
        this.grantUserSearch = val;
        const sel = document.getElementById('admin-grant-user');
        if (sel) sel.innerHTML = this.renderGrantUserOptions();
    },

    async grantItem(e) {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.target).entries());
        const all = this.unifiedUsers || this._buildUnifiedUsers();
        const target = all.find(u => u.rowKey === body.recipient_key);
        if (!target) {
            Game.toast('Vui lòng chọn 1 người chơi nhận quà!', 'error');
            return;
        }
        const cart = this.giftCart || [];
        if (cart.length === 0) {
            Game.toast('Giỏ quà đang trống! Hãy tick chọn ít nhất 1 vật phẩm ở lưới phía trên!', 'error');
            return;
        }
        try {
            const customNote = (document.getElementById('admin-grant-note')?.value || '').trim();
            if (target.gardenId && window.CloudSync && CloudSync.ready) {
                const payloadItems = cart.map(c => ({
                    itemType: c.itemType,
                    itemId: c.itemId,
                    itemName: c.itemName,
                    amount: c.amount || 1,
                    customName: c.customName || '',
                    customSound: c.customSound || ''
                }));
                await CloudSync.adminGrantBundle(target.gardenId, payloadItems, customNote);
            } else {
                throw new Error('Người chơi này chưa có Mã Vườn Firebase để nhận thư!');
            }
            SoundFX.playLevelUp();
            Game.toast(`📬 Đã gửi thư combo ${cart.length} món quà vào Hộp Thư của ${target.display_name} (#${target.gardenId})!`);
            this.giftCart = [];
            const noteEl = document.getElementById('admin-grant-note');
            if (noteEl) noteEl.value = '';
            this._refreshGiftCartUI();
            await this.reload();
        } catch (err) {
            SoundFX.playError();
            Game.toast(err.message, 'error');
        }
    }
};
