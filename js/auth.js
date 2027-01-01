// js/auth.js
// Sistem Login, Session, dan Role Guard

const Auth = {
    // Key untuk menyimpan sesi pada tab aktif
    SESSION_KEY: 'absen_guru_session',

    // Mendapatkan data sesi yang sedang aktif
    getSession: function() {
        localStorage.removeItem(this.SESSION_KEY);
        const storedSession = sessionStorage.getItem(this.SESSION_KEY);
        if (!storedSession) return null;

        try {
            const session = JSON.parse(storedSession);
            if (this.isValidSession(session)) return session;
        } catch (error) {
            console.error('Data sesi tidak valid:', error);
        }

        sessionStorage.removeItem(this.SESSION_KEY);
        return null;
    },

    isValidSession: function(session) {
        return Boolean(
            session &&
            typeof session === 'object' &&
            !Array.isArray(session) &&
            (typeof session.id === 'string' || typeof session.id === 'number') &&
            typeof session.username === 'string' &&
            session.username.trim() &&
            typeof session.role === 'string' &&
            session.role.trim()
        );
    },

    // Proses Login
    login: async function(username, password) {
        // Cari user di tabel Supabase
        const { data, error } = await db
            .from('users')
            .select('*, lembaga:lembaga_id(*)') // Join tabel lembaga
            .eq('username', username)
            .eq('password', password) // Sesuai permintaan, pakai plain text dulu
            .single();

        if (error || !data) {
            throw new Error('Username atau password salah!');
        }

        localStorage.removeItem(this.SESSION_KEY);
        sessionStorage.setItem(this.SESSION_KEY, JSON.stringify(data));
        return data;
    },

    // Proses Logout
    logout: function() {
        sessionStorage.clear();
        localStorage.clear();
        window.location.replace('login.html');
    },

    // Mendapatkan Role user yang login
    getRole: function() {
        const session = this.getSession();
        return session ? session.role : null;
    },

    // Mendapatkan Lembaga ID user yang login
    getLembagaId: function() {
        const session = this.getSession();
        return session ? session.lembaga_id : null;
    },

    // Mendapatkan Nama Lembaga (dari join data)
    getLembagaNama: function() {
        const session = this.getSession();
        if (session && session.lembaga) {
            return session.lembaga.nama;
        }
        return 'Semua Lembaga'; // Untuk superadmin
    },

    // Melindungi halaman (Panggil di setiap halaman)
    guard: function(allowedRoles) {
        const session = this.getSession();
        
        // Jika belum login, lempar ke halaman login
        if (!session) {
            window.location.replace('login.html');
            return false;
        }

        // Jika role tidak diizinkan, lempar ke dashboard
        if (allowedRoles && !allowedRoles.includes(session.role)) {
            alert('Anda tidak memiliki akses ke halaman ini!');
            window.location.replace('index.html');
            return false;
        }

        return true;
    },

    // ==============================
    // HELPER CEK ROLE
    // ==============================
    isSuperAdmin: function() {
        return this.getRole() === 'superadmin';
    },

    isAdmin: function() {
        return this.getRole() ? this.getRole().startsWith('admin_') : false;
    },

    isLembagaAdmin: function(session = null) {
        const activeSession = session || this.getSession();
        return Boolean(
            activeSession &&
            activeSession.lembaga_id &&
            activeSession.role !== 'superadmin' &&
            activeSession.role.startsWith('admin_')
        );
    },

    isPengabsen: function() {
        return this.getRole() ? this.getRole().startsWith('pengabsen_') : false;
    },

    isPembacaRekap: function() {
        return this.getRole() === 'pembaca_rekap';
    }
};