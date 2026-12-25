// API client with seamless GitHub Pages / Static localStorage mode fallback
const API = {
    token: localStorage.getItem('kvtm_token') || '',
    forceLocal: (
        location.protocol === 'file:' ||
        location.hostname.endsWith('github.io') ||
        location.search.includes('static=1') ||
        window.KVTM_STATIC_MODE === true
    ),

    setToken(token) {
        this.token = token || '';
        if (this.token) {
            localStorage.setItem('kvtm_token', this.token);
        } else {
            localStorage.removeItem('kvtm_token');
        }
    },

    async request(method, path, body = null) {
        if (this.forceLocal && typeof LocalBackend !== 'undefined') {
            return LocalBackend.handle(method, path, body || {}, this.token);
        }
        const headers = { 'Content-Type': 'application/json' };
        if (this.token) {
            headers['Authorization'] = `Bearer ${this.token}`;
        }
        const opts = { method, headers };
        if (body !== null && method !== 'GET') {
            opts.body = JSON.stringify(body);
        }
        try {
            const res = await fetch(path, opts);
            // If static host returns 404/405 for /api/*, auto-switch to localStorage mode!
            if ((res.status === 404 || res.status === 405) && typeof LocalBackend !== 'undefined') {
                this.forceLocal = true;
                return LocalBackend.handle(method, path, body || {}, this.token);
            }
            let data = {};
            try {
                data = await res.json();
            } catch (e) {
                if (typeof LocalBackend !== 'undefined') {
                    this.forceLocal = true;
                    return LocalBackend.handle(method, path, body || {}, this.token);
                }
                data = { error: 'Lỗi phản hồi từ máy chủ' };
            }
            if (!res.ok) {
                if (res.status === 401 && path !== '/api/auth/login') {
                    this.setToken('');
                }
                throw new Error(data.error || `HTTP ${res.status}`);
            }
            return data;
        } catch (err) {
            // Network error when offline or static host -> fall back to localStorage mode
            if (err instanceof TypeError && typeof LocalBackend !== 'undefined') {
                this.forceLocal = true;
                return LocalBackend.handle(method, path, body || {}, this.token);
            }
            throw err;
        }
    },

    get(path) {
        return this.request('GET', path);
    },
    post(path, body = {}) {
        return this.request('POST', path, body);
    },
    del(path, body = {}) {
        return this.request('DELETE', path, body);
    }
};
