// ZingPlay / Zing Me 2.5D Hand-Painted PNG Sprite Renderer + Live Elemental VFX
const Sprites = {
    // 2.5D Fluffy Multi-Color Cloud Island Platform (Layer 1 Back + Layer 3 Front Cloud Puff Collar & Soft AO Contact Shadow!)
    cloudIsland(floorNum, isLocked = false) {
        const themeIdx = ((Math.max(1, Number(floorNum) || 1) - 1) % 5) + 1; // 1..5
        const collarHtml = isLocked ? '' : `
        <div class="cloud-collar cloud-theme-${themeIdx}" aria-hidden="true">
            <div class="cloud-collar-ao-top"></div>
            <svg class="cloud-collar-puff" viewBox="0 0 260 110" preserveAspectRatio="none">
                <defs>
                    <linearGradient id="cPuffGrad_${themeIdx}" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.98"/>
                        <stop offset="62%" stop-color="#f0f9ff" stop-opacity="0.96"/>
                        <stop offset="100%" stop-color="var(--cloud-tint, #fde68a)" stop-opacity="0.92"/>
                    </linearGradient>
                    <radialGradient id="cPuffSoft" cx="50%" cy="60%" r="55%">
                        <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
                        <stop offset="78%" stop-color="#f8fafc" stop-opacity="0.94"/>
                        <stop offset="100%" stop-color="#e0f2fe" stop-opacity="0"/>
                    </radialGradient>
                </defs>
                <!-- Soft lower contact shadow under cloud belly where trunk exits below -->
                <ellipse cx="130" cy="96" rx="74" ry="13" fill="rgba(15, 55, 35, 0.24)"/>
                <!-- Multi-lobe fluffy front cloud collar hugging the lower half of the Beanstalk -->
                <path d="M 16,84 C 12,62 34,46 60,52 C 74,34 104,34 122,46 C 142,32 178,34 192,50 C 218,44 246,58 244,82 C 242,96 218,100 190,98 C 166,104 134,104 114,98 C 86,104 42,102 22,94 Z"
                      fill="url(#cPuffGrad_${themeIdx})"/>
                <!-- Creamy sunlit upper puff highlights -->
                <ellipse cx="76" cy="58" rx="34" ry="16" fill="url(#cPuffSoft)" opacity="0.92"/>
                <ellipse cx="134" cy="54" rx="40" ry="18" fill="url(#cPuffSoft)" opacity="0.95"/>
                <ellipse cx="188" cy="60" rx="32" ry="15" fill="url(#cPuffSoft)" opacity="0.88"/>
            </svg>
            <div class="cloud-collar-ao-bottom"></div>
        </div>`;
        return `
        <div class="cloud-island-wrap cloud-theme-${themeIdx} ${isLocked ? 'locked' : ''}" aria-hidden="true">
            <img src="assets/sprites/cloud_island.png?v=202612261606" alt="Tầng Mây ${floorNum}" class="cloud-island-img ${isLocked ? 'locked' : ''}" draggable="false" />
            <div class="cloud-belly-tint"></div>
        </div>
        ${collarHtml}`;
    },

    // 2.5D Hand-Painted Seamless Infinite Beanstalk (Top + CSS repeat-y Middle + Base = only 3 DOM nodes even at 100 floors!)
    beanstalkStack(midHeightPx = 600) {
        const h = Math.max(120, Math.round(midHeightPx));
        return `
            <img src="assets/sprites/beanstalk_top.png?v=202612261606" alt="" class="beanstalk-piece beanstalk-top-piece" draggable="false" />
            <div class="beanstalk-piece beanstalk-repeat-mid" style="height:${h}px;"></div>
            <img src="assets/sprites/beanstalk_base.png?v=202612261606" alt="" class="beanstalk-piece beanstalk-base-piece" draggable="false" />`;
    },

    // 2.5D Hand-Painted Floating Royal Airship
    floatingAirship() {
        return `<img src="assets/sprites/airship_balloon.png?v=202612261606" alt="Khinh Khí Cầu Hoàng Gia" class="floating-airship-img" draggable="false" />`;
    },

    getPotElement(potObj) {
        if (!potObj) return { key: 'none', label: '' };
        const code = potObj.code || '';
        const tier = potObj.tier || 'common';
        if (['elem_lightning', 'vip_mythic', 'zodiac_aquarius', 'zodiac_gemini', 'myth_zeus'].includes(code)) {
            return { key: 'lightning', label: '⚡ Sấm Chớp' };
        }
        if (['elem_fire', 'dragon_legend', 'zodiac_aries', 'zodiac_leo', 'zodiac_sagittarius', 'agate', 'myth_apollo'].includes(code)) {
            return { key: 'fire', label: '🔥 Lửa Cháy' };
        }
        if (['elem_ice', 'crystal_prism', 'diamond_pot', 'fest_reindeer', 'fest_sleigh', 'fest_santa'].includes(code)) {
            return { key: 'ice', label: '❄️ Băng Giá' };
        }
        if (['cloud_blue', 'zodiac_cancer', 'zodiac_pisces', 'myth_poseidon'].includes(code)) {
            return { key: 'water', label: '🌊 Thủy Triều' };
        }
        if (['elem_storm', 'jade_emerald', 'zodiac_libra', 'zodiac_virgo', 'zodiac_taurus'].includes(code)) {
            return { key: 'wind', label: '🌪️ Phong Bão' };
        }
        if (['fest_halloween', 'zodiac_scorpio', 'quartz', 'myth_hades'].includes(code)) {
            return { key: 'dark', label: '🔮 Ma Thuật' };
        }
        if (code === 'fest_valentine') return { key: 'hearts', label: '💕 Tình Yêu' };
        if (code === 'fest_tet' || code === 'event_dragon_tet') return { key: 'blossom', label: '🌼 Hoa Mai' };
        if (code === 'fest_midautumn') return { key: 'lantern', label: '🏮 Đèn Lồng' };
        if (code === 'vip_fairytale' || code === 'vip_ruby' || code === 'royal_gold' || tier === 'vip' || tier === 'legendary') {
            return { key: 'mythic', label: '✨ Hào Quang' };
        }
        if (tier === 'star' || code.startsWith('star_')) return { key: 'mythic', label: '🌟 Ánh Sao' };
        if (tier === 'epic' || tier === 'rare' || tier === 'zodiac') return { key: 'shimmer', label: '✨ Ánh Kim' };
        return { key: 'none', label: '' };
    },

    getPotEffectClass(potObj, level = 0) {
        if (!potObj) return 'pot-fx-wrap';
        const elem = this.getPotElement(potObj).key;
        const classes = ['pot-fx-wrap'];
        if (elem !== 'none') classes.push(`pot-fx-${elem}`);
        if (potObj.code?.startsWith('zodiac_') || potObj.tier === 'zodiac') classes.push('pot-fx-zodiac');
        if (level > 0) classes.push('pot-fx-upgraded');
        return classes.join(' ');
    },

    renderElementalSVG(elemKey) {
        // Strictly capped at max 3 particles per pot for zero CPU bloat!
        if (elemKey === 'lightning') {
            return `
            <g class="fx-lightning-bolts">
                <polyline points="16,12 10,28 17,30 12,48" fill="none" stroke="#fef08a" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
                <polyline points="84,14 90,30 83,32 88,50" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
            </g>`;
        }
        if (elemKey === 'fire') {
            return `
            <g class="fx-fire-flames">
                <circle class="fx-ember" cx="14" cy="36" r="2.8" fill="#fb923c"/>
                <circle class="fx-ember" cx="84" cy="32" r="2.8" fill="#f97316"/>
                <circle class="fx-ember" cx="50" cy="8" r="2.4" fill="#fef08a"/>
            </g>`;
        }
        if (elemKey === 'ice') {
            return `
            <g class="pot-snow-particles">
                <text x="8" y="24" font-size="11" fill="#ffffff">❄</text>
                <text x="80" y="20" font-size="11" fill="#e0f2fe">❄</text>
                <text x="82" y="62" font-size="10" fill="#bae6fd">✦</text>
            </g>`;
        }
        if (elemKey === 'water') {
            return `
            <g class="fx-water-bubbles">
                <circle cx="14" cy="54" r="4" fill="rgba(186,230,253,0.75)" stroke="#ffffff" stroke-width="1.1"/>
                <circle cx="86" cy="46" r="3.6" fill="rgba(125,211,252,0.75)" stroke="#ffffff" stroke-width="1.1"/>
                <circle cx="82" cy="20" r="2.8" fill="rgba(224,242,254,0.88)" stroke="#38bdf8" stroke-width="1"/>
            </g>`;
        }
        if (elemKey === 'wind') {
            return `
            <g class="fx-wind-swirl">
                <ellipse cx="14" cy="26" rx="4" ry="2" transform="rotate(-30 14 26)" fill="#4ade80"/>
                <ellipse cx="86" cy="46" rx="4" ry="2" transform="rotate(25 86 46)" fill="#86efac"/>
                <text x="80" y="20" font-size="10" fill="#a7f3d0">✦</text>
            </g>`;
        }
        if (elemKey === 'dark') {
            return `
            <g class="pot-spooky-wisps">
                <circle cx="14" cy="26" r="3" fill="#e879f9"/>
                <circle cx="86" cy="24" r="3" fill="#fb923c"/>
                <text x="82" y="60" font-size="10" fill="#c084fc">✦</text>
            </g>`;
        }
        if (elemKey === 'hearts') {
            return `<g class="pot-heart-particles"><text x="10" y="26" font-size="12" fill="#fb7185">♥</text><text x="80" y="22" font-size="10" fill="#f43f5e">♥</text></g>`;
        }
        if (elemKey === 'mythic' || elemKey === 'blossom' || elemKey === 'lantern') {
            return `<g class="pot-star-particles"><text x="8" y="18" font-size="11" fill="#fde047">✦</text><text x="82" y="20" font-size="11" fill="#ffffff">✦</text></g>`;
        }
        return '';
    },

    getPotSpriteAsset(potObj) {
        const code = potObj ? potObj.code : 'terracotta';
        const map = {
            terracotta: { src: 'pot_terracotta.png', filter: '' },
            bronze: { src: 'pot_terracotta.png', filter: 'hue-rotate(15deg) saturate(1.25) brightness(0.92)' },
            ceramic_red: { src: 'pot_ceramic_red.png', filter: '' },
            silver: { src: 'pot_diamond_pot.png', filter: 'saturate(0.15) brightness(1.04)' },
            cloud_blue: { src: 'pot_cloud_blue.png', filter: '' },
            // 5 Gem Pots (assets/pots/)
            granite: { dir: 'pots', src: 'pot_gem_granite.png', filter: '' },
            agate: { dir: 'pots', src: 'pot_gem_agate.png', filter: '' },
            jade_emerald: { dir: 'pots', src: 'pot_gem_emerald.png', filter: '' },
            quartz: { dir: 'pots', src: 'pot_gem_quartz.png', filter: '' },
            royal_gold: { src: 'pot_royal_gold.png', filter: '' },
            crystal_prism: { src: 'pot_crystal_prism.png', filter: '' },
            diamond_pot: { dir: 'pots', src: 'pot_gem_diamond.png', filter: '' },
            // 6 Mythological & VIP Event Pots (assets/pots/)
            myth_zeus: { dir: 'pots', src: 'pot_myth_zeus.png', filter: '' },
            myth_poseidon: { dir: 'pots', src: 'pot_myth_poseidon.png', filter: '' },
            myth_hades: { dir: 'pots', src: 'pot_myth_hades.png', filter: '' },
            myth_athena: { dir: 'pots', src: 'pot_myth_athena.png', filter: '' },
            myth_apollo: { dir: 'pots', src: 'pot_myth_apollo.png', filter: '' },
            event_dragon_tet: { dir: 'pots', src: 'pot_event_dragon_tet.png', filter: '' },
            dragon_legend: { src: 'pot_dragon_legend.png', filter: '' },
            vip_mythic: { src: 'pot_vip_mythic.png', filter: '' },
            vip_ruby: { src: 'pot_ceramic_red.png', filter: 'hue-rotate(-18deg) saturate(1.45) contrast(1.08)' },
            vip_fairytale: { src: 'pot_crystal_prism.png', filter: 'hue-rotate(-20deg) saturate(1.25) brightness(1.06)' },
            elem_lightning: { src: 'pot_elem_lightning.png', filter: '' },
            elem_fire: { src: 'pot_elem_fire.png', filter: '' },
            elem_ice: { src: 'pot_elem_ice.png', filter: '' },
            elem_storm: { src: 'pot_jade_emerald.png', filter: 'hue-rotate(15deg) saturate(1.3) brightness(1.06)' },
            fest_santa: { src: 'pot_fest_santa.png', filter: '' },
            fest_reindeer: { src: 'pot_fest_santa.png', filter: 'hue-rotate(25deg) saturate(0.85) brightness(0.95)' },
            fest_sleigh: { src: 'pot_royal_gold.png', filter: 'hue-rotate(-28deg) saturate(1.3)' },
            fest_midautumn: { src: 'pot_royal_gold.png', filter: 'hue-rotate(-14deg) saturate(1.25)' },
            fest_tet: { src: 'pot_ceramic_red.png', filter: 'saturate(1.35) brightness(1.06)' },
            fest_halloween: { src: 'pot_fest_halloween.png', filter: '' },
            fest_valentine: { src: 'pot_fest_valentine.png', filter: '' },
            // 6 Star Pots (assets/pots/)
            star_shooting: { dir: 'pots', src: 'pot_star_shooting.png', filter: '' },
            star_evening: { dir: 'pots', src: 'pot_star_evening.png', filter: '' },
            star_morning: { dir: 'pots', src: 'pot_star_morning.png', filter: '' },
            star_venus: { dir: 'pots', src: 'pot_star_venus.png', filter: '' },
            star_comet: { dir: 'pots', src: 'pot_star_comet.png', filter: '' },
            star_bright: { dir: 'pots', src: 'pot_star_bright.png', filter: '' },
            // 12 Zodiac Pots (assets/pots/)
            zodiac_aries: { dir: 'pots', src: 'pot_zodiac_aries.png', filter: '' },
            zodiac_taurus: { dir: 'pots', src: 'pot_zodiac_taurus.png', filter: '' },
            zodiac_gemini: { dir: 'pots', src: 'pot_zodiac_gemini.png', filter: '' },
            zodiac_cancer: { dir: 'pots', src: 'pot_zodiac_cancer.png', filter: '' },
            zodiac_leo: { dir: 'pots', src: 'pot_zodiac_leo.png', filter: '' },
            zodiac_virgo: { dir: 'pots', src: 'pot_zodiac_virgo.png', filter: '' },
            zodiac_libra: { dir: 'pots', src: 'pot_zodiac_libra.png', filter: '' },
            zodiac_scorpio: { dir: 'pots', src: 'pot_zodiac_scorpio.png', filter: '' },
            zodiac_sagittarius: { dir: 'pots', src: 'pot_zodiac_sagittarius.png', filter: '' },
            zodiac_capricorn: { dir: 'pots', src: 'pot_zodiac_capricorn.png', filter: '' },
            zodiac_aquarius: { dir: 'pots', src: 'pot_zodiac_aquarius.png', filter: '' },
            zodiac_pisces: { dir: 'pots', src: 'pot_zodiac_pisces.png', filter: '' },
        };
        return map[code] || { src: 'pot_royal_gold.png', filter: '' };
    },

    // ================= 2.5D HAND-PAINTED POTS + LIVE ELEMENTAL VFX =================
    pot(potObj, level = 0, size = 86) {
        const code = potObj ? potObj.code : 'terracotta';
        const asset = this.getPotSpriteAsset(potObj);
        const dir = asset.dir || 'sprites';
        const fxClass = this.getPotEffectClass(potObj, level);
        const elemSVG = this.renderElementalSVG(this.getPotElement(potObj).key);
        const zodiacGlyphs = {
            zodiac_aries: '♈', zodiac_taurus: '♉', zodiac_gemini: '♊', zodiac_cancer: '♋',
            zodiac_leo: '♌', zodiac_virgo: '♍', zodiac_libra: '♎', zodiac_scorpio: '♏',
            zodiac_sagittarius: '♐', zodiac_capricorn: '♑', zodiac_aquarius: '♒', zodiac_pisces: '♓'
        };
        const glyph = zodiacGlyphs[code] ? `<span class="pot-zodiac-badge">${zodiacGlyphs[code]}</span>` : '';
        const lvlHtml = level > 0 ? `<span class="pot-level-pill">+${level}</span>` : '';

        return `
        <div class="${fxClass}" style="width:${size}px;height:${Math.round(size * 0.92)}px;">
            <img src="assets/${dir}/${asset.src}?v=202612261606" alt="${potObj?.name || 'Chậu'}"
                 class="sprite-pot-img"
                 style="${asset.filter ? `filter:${asset.filter};` : ''}"
                 loading="lazy" decoding="async" draggable="false" />
            ${elemSVG ? `<svg viewBox="0 0 100 90" class="pot-vfx-overlay" aria-hidden="true">${elemSVG}</svg>` : ''}
            ${glyph}
            ${lvlHtml}
        </div>`;
    },

    getPlantSpriteAsset(plantObj) {
        const code = plantObj ? plantObj.code : 'rose';
        const cat = plantObj ? plantObj.category : 'flower';
        const map = {
            rose: { src: 'plant_rose.png', filter: '' },
            daisy: { src: 'plant_daisy.png', filter: '' },
            sunflower: { src: 'plant_sunflower.png', filter: '' },
            lavender: { src: 'plant_lavender.png', filter: '' },
            tulip: { src: 'plant_tulip.png', filter: '' },
            lotus: { src: 'plant_lotus.png', filter: '' },
            sakura: { src: 'plant_sakura.png', filter: '' },
            apple: { src: 'plant_apple.png', filter: '' },
            peach: { src: 'plant_peach.png', filter: '' },
            clover_gold: { src: 'plant_clover_gold.png', filter: '' },
            clover_violet: { src: 'plant_clover_violet.png', filter: '' },
            blue_rose: { src: 'plant_blue_rose.png', filter: '' },
            phoenix_flower: { src: 'plant_phoenix_flower.png', filter: '' },
            // Sibling 2.5D tinted variants
            cotton: { src: 'plant_daisy.png', filter: 'saturate(0.35) brightness(1.12)' },
            lemon: { src: 'plant_apple.png', filter: 'hue-rotate(52deg) saturate(1.35) brightness(1.08)' },
            orchid: { src: 'plant_clover_violet.png', filter: 'hue-rotate(32deg) saturate(1.25)' },
            hydrangea: { src: 'plant_lavender.png', filter: 'hue-rotate(-38deg) saturate(1.25) brightness(1.06)' },
            dandelion_wish: { src: 'plant_daisy.png', filter: 'hue-rotate(12deg) brightness(1.15)' },
            snow_lotus: { src: 'plant_lotus.png', filter: 'hue-rotate(195deg) saturate(1.15) brightness(1.12)' },
            night_queen: { src: 'plant_lotus.png', filter: 'hue-rotate(225deg) saturate(1.4) brightness(1.04)' },
            golden_lily: { src: 'plant_tulip.png', filter: 'hue-rotate(50deg) saturate(1.35) brightness(1.1)' },
            candy_tree: { src: 'plant_sakura.png', filter: 'hue-rotate(15deg) saturate(1.35) brightness(1.08)' },
            spider_lily: { src: 'plant_phoenix_flower.png', filter: 'hue-rotate(-24deg) saturate(1.4)' },
            paradise_bird: { src: 'plant_phoenix_flower.png', filter: 'hue-rotate(285deg) saturate(1.4) brightness(1.08)' },
            diamond_bean: { src: 'plant_blue_rose.png', filter: 'hue-rotate(-14deg) saturate(1.2) brightness(1.16)' },
            solar_sunflower: { src: 'plant_sunflower.png', filter: 'saturate(1.35) brightness(1.12)' },
        };
        if (map[code]) return map[code];
        if (cat === 'fruit') return { src: 'plant_apple.png', filter: '' };
        if (cat === 'legendary') return { src: 'plant_clover_gold.png', filter: '' };
        return { src: 'plant_rose.png', filter: '' };
    },

    WOODY_PLANTS: new Set([
        'apple', 'lemon', 'coffee', 'peach', 'sakura', 'candy_tree'
    ]),

    // 16 ZingPlay plants with bespoke Stage 3 & Stage 4 PNGs in assets/plants/
    PLANTS_34_SET: new Set([
        'apple', 'cotton', 'lemon', 'tea', 'lavender', 'pineapple',
        'lily', 'coffee', 'lotus', 'orchid', 'peach', 'sakura',
        'hydrangea', 'peony', 'crystal_flower', 'phoenix_flower'
    ]),

    FOUR_STAGE_PLANTS: new Set([
        'snowdrop', 'strawberry', 'tulip', 'watermelon',
        'golden_lotus', 'magic_mushroom', 'magic_bean'
    ]),

    // ================= 2.5D HAND-PAINTED FLOWERS & GROWTH STAGES =================
    plant(plantObj, stage = 3, size = 96) {
        const code = plantObj ? plantObj.code : 'rose';
        const isWoody = this.WOODY_PLANTS.has(code);
        const hasNew34 = this.PLANTS_34_SET.has(code);
        const hasDedicatedStages = this.FOUR_STAGE_PLANTS.has(code);

        // Stage 1 (stage=0) & Stage 2 (stage=1): Shared common_herb_1/2 or common_tree_1/2 (ZingPlay authentic!)
        if (stage === 0 || stage === 1) {
            const stageNum = stage + 1;
            const sharedFile = `${isWoody ? 'common_tree' : 'common_herb'}_${stageNum}.png`;
            const scales = [0.62, 0.74];
            const sways = ['', 'sway-slow'];
            const dim = Math.round(size * scales[stage]);
            return `<div class="plant-stage-wrap ${sways[stage]}" style="width:${dim}px;height:${dim}px;"><img src="assets/plants/${sharedFile}?v=202612261606" alt="${plantObj?.name || 'Cây'}" class="sprite-plant-img" loading="lazy" decoding="async" draggable="false" /></div>`;
        }

        // Stage 3 (stage=2): Budding / Unripe fruit
        if (stage === 2) {
            const dir = hasNew34 ? 'plants' : 'sprites';
            const src = hasNew34 ? `${code}_3.png` : (hasDedicatedStages ? `${code}_3.png` : 'stage_2.png');
            const dim = Math.round(size * 0.88);
            return `<div class="plant-stage-wrap sway-med" style="width:${dim}px;height:${dim}px;"><img src="assets/${dir}/${src}?v=202612261606" alt="${plantObj?.name || 'Cây'}" class="sprite-plant-img" loading="lazy" decoding="async" draggable="false" /></div>`;
        }

        // Stage 4 (stage>=3 — Nở rộ / Chín mọng): 2.5D Hand-Painted Sprite + Effects!
        let dir = 'sprites';
        let asset;
        if (hasNew34) {
            dir = 'plants';
            asset = { src: `${code}_4.png`, filter: '' };
        } else if (hasDedicatedStages) {
            asset = { src: `${code}_4.png`, filter: '' };
        } else {
            asset = this.getPlantSpriteAsset(plantObj);
        }
        const isLegend = plantObj?.category === 'legendary';
        const isFrost = code === 'snowdrop' || code === 'blue_rose' || code === 'snow_lotus' || code === 'crystal_flower';
        return `
        <div class="bloom-fx-wrap ${isLegend ? 'bloom-legend' : ''} ${isFrost ? 'bloom-frost' : ''}" style="width:${size}px;height:${size}px;">
            <img src="assets/${dir}/${asset.src}?v=202612261606" alt="${plantObj?.name || 'Hoa'}"
                 class="sprite-plant-img sway-bloom"
                 style="${asset.filter ? `filter:${asset.filter};` : ''}"
                 loading="lazy" decoding="async" draggable="false" />
            <svg viewBox="0 0 100 100" class="plant-vfx-overlay" aria-hidden="true">
                <g class="bloom-sparkle">
                    <path d="M16,18 L18.5,10 L21,18 L29,20.5 L21,23 L18.5,31 L16,23 L8,20.5 Z" fill="${isFrost ? '#e0f2fe' : '#fffbeb'}"/>
                    <path d="M82,14 L84,8 L86,14 L92,16 L86,18 L84,24 L82,18 L76,16 Z" fill="#ffffff"/>
                    ${isFrost ? '<text x="74" y="34" font-size="11" fill="#bae6fd">❄</text><text x="14" y="42" font-size="10" fill="#ffffff">❄</text>' : ''}
                    ${isLegend ? '<circle cx="50" cy="8" r="3" fill="#fde047"/>' : ''}
                </g>
            </svg>
        </div>`;
    },

    bug(bugType = 'caterpillar', size = 44) {
        const isBeetle = bugType === 'butterfly' || bugType === 'firefly' || bugType === 'beetle';
        const src = isBeetle ? 'bug_beetle.png' : 'bug_caterpillar.png';
        return `
        <div class="bug-sprite-wrap" style="width:${size}px;height:${size}px;">
            <img src="assets/sprites/${src}?v=202612261606" alt="Sâu Bọ" class="bug-sprite-img" draggable="false" />
            <span class="bug-alert-dot">!</span>
        </div>`;
    },

    machine(machineObj, isWorking = false, size = 76) {
        const color = machineObj ? machineObj.color : '#ff9f1c';
        const accent = machineObj ? machineObj.accent : '#ffbf69';
        return `
        <svg viewBox="0 0 100 100" width="${size}" height="${size}" class="sprite-machine ${isWorking ? 'working' : ''}">
            <ellipse cx="50" cy="88" rx="34" ry="8" fill="rgba(15,30,60,0.22)"/>
            <rect x="64" y="16" width="12" height="24" rx="4" fill="#64748b" stroke="#1e293b" stroke-width="2.2"/>
            ${isWorking ? `
                <circle cx="70" cy="10" r="6" fill="#ffffff" opacity="0.9" class="steam-puff"/>
                <circle cx="77" cy="4" r="4.5" fill="#ffffff" opacity="0.75" class="steam-puff"/>
            ` : ''}
            <rect x="18" y="34" width="64" height="48" rx="14" fill="${color}" stroke="#4a2511" stroke-width="2.6"/>
            <rect x="24" y="40" width="52" height="16" rx="8" fill="${accent}" opacity="0.9"/>
            <circle cx="50" cy="60" r="14" fill="#e0f2fe" stroke="#4a2511" stroke-width="2.6"/>
            <circle cx="50" cy="60" r="9" fill="${isWorking ? '#fde047' : '#7dd3fc'}"/>
            <path d="M44 55 Q48 51 53 53" stroke="#fff" stroke-width="2.5" stroke-linecap="round" fill="none"/>
            <path d="M14 38 Q50 13 86 38 Z" fill="${accent}" stroke="#4a2511" stroke-width="2.6"/>
            <circle cx="24" cy="70" r="7.5" fill="#fde047" stroke="#7f4f24" stroke-width="2"/>
            <circle cx="76" cy="70" r="7.5" fill="#fde047" stroke="#7f4f24" stroke-width="2"/>
        </svg>`;
    },

    npcAvatar(avatarCode, size = 50) {
        const palettes = {
            red_riding: { bg: '#ffe5ec', hood: '#d62828', hair: '#582f0e', skin: '#ffddb3' },
            snow_white: { bg: '#e0fbfc', hood: '#1d3557', hair: '#1d1d1d', skin: '#ffe5d9' },
            wolf: { bg: '#ede9fe', hood: '#6c757d', hair: '#495057', skin: '#adb5bd' },
            owl: { bg: '#fef3c7', hood: '#bc6c25', hair: '#dda15e', skin: '#fefae0' },
            fairy: { bg: '#f3e8ff', hood: '#9b5de5', hair: '#ffd166', skin: '#ffe5d9' },
            airship: { bg: '#dbeafe', hood: '#f77f00', hair: '#fcbf49', skin: '#ffffff' },
        };
        const p = palettes[avatarCode] || palettes.red_riding;
        if (avatarCode === 'airship') {
            return `<img src="assets/sprites/airship_balloon.png?v=202612261606" width="${size}" height="${size}" style="object-fit:contain;" alt="Khinh Khí Cầu" />`;
        }
        return `
        <svg viewBox="0 0 64 64" width="${size}" height="${size}">
            <circle cx="32" cy="32" r="30" fill="${p.bg}" stroke="${p.hood}" stroke-width="3"/>
            <path d="M12 54 Q32 36 52 54" fill="${p.hood}"/>
            <circle cx="32" cy="29" r="14" fill="${p.skin}" stroke="#7f5539" stroke-width="1.6"/>
            <path d="M18 26 Q32 10 46 26 Q40 18 32 20 Q24 18 18 26 Z" fill="${p.hair}"/>
            <circle cx="27" cy="29" r="2.3" fill="#222"/>
            <circle cx="37" cy="29" r="2.3" fill="#222"/>
            <path d="M28 35 Q32 39 36 35" stroke="#c9184a" stroke-width="2.2" stroke-linecap="round" fill="none"/>
        </svg>`;
    },

    itemIcon(type, code, catalog, size = 40) {
        if (type === 'crop') {
            const p = (catalog.plants || []).find(x => x.code === code);
            return this.plant(p, 3, size);
        }
        if (type === 'pot') {
            const p = (catalog.pots || []).find(x => x.code === code);
            return this.pot(p, 0, size);
        }
        if (type === 'product') {
            const r = (catalog.recipes || []).find(x => x.code === code);
            const c = r ? r.color : '#ff4d6d';
            return `
            <svg viewBox="0 0 64 64" width="${size}" height="${size}">
                <rect x="14" y="18" width="36" height="36" rx="10" fill="${c}" stroke="#590d22" stroke-width="2.5"/>
                <rect x="22" y="10" width="20" height="10" rx="4" fill="#fde047" stroke="#7f4f24" stroke-width="2"/>
                <circle cx="32" cy="36" r="9" fill="#ffffff" opacity="0.9"/>
                <path d="M28 36 L31 39 L37 32" stroke="${c}" stroke-width="3" stroke-linecap="round" fill="none"/>
            </svg>`;
        }
        if (code === 'fertilizer') {
            return `<svg viewBox="0 0 64 64" width="${size}" height="${size}"><rect x="16" y="18" width="32" height="36" rx="8" fill="#4ade80" stroke="#14532d" stroke-width="2.5"/><path d="M22 18 L26 10 L38 10 L42 18 Z" fill="#fde047" stroke="#14532d" stroke-width="2"/><path d="M32 28 L35 35 L42 35 L36 39 L38 46 L32 42 L26 46 L28 39 L22 35 L29 35 Z" fill="#fffbeb"/></svg>`;
        }
        if (code === 'upgrade_stone') {
            return `<img src="assets/ui/item_star_stone.png?v=202612261606" width="${size}" height="${size}" style="object-fit:contain;" alt="Đá Nâng Cấp" />`;
        }
        if (code === 'lucky_charm') {
            return `<img src="assets/ui/item_magic_dust.png?v=202612261606" width="${size}" height="${size}" style="object-fit:contain;" alt="Bụi Phép May Mắn" />`;
        }
        return `<span style="font-size:${Math.round(size * 0.7)}px">✨</span>`;
    }
};
