// js/app.js
// Dashboard Logic (Hijriyah Based & Real-time Clock) — Versi Bento + Diagram

let lembagaChartInstance = null;

document.addEventListener('DOMContentLoaded', async function() {
    await HijriCalendar.ready;
    
    const session = Auth.getSession();
    if (!session) { window.location.href = 'login.html'; return; }

    // GUARD: Pengabsen tidak boleh akses Dashboard
    if (session.role.startsWith('pengabsen_')) {
        window.location.href = 'absen.html'; 
        return;
    }

    initUI(session);
    startClock();
    try {
        await Promise.all([
            loadDashboardData(session),
            loadAttendanceReminder(session)
        ]);
    } finally {
        AppLoading.hide();
    }
});

function initUI(session) {
    const today = new Date();
    const hariNama = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const bulanNama = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    
    const masehiStr = `${hariNama[today.getDay()]}, ${today.getDate()} ${bulanNama[today.getMonth()]} ${today.getFullYear()}`;
    const hijriStr = HijriCalendar.format(today);
    
    document.getElementById('hijriSidebar').textContent = hijriStr;
    document.getElementById('gregorianSidebar').textContent = masehiStr;
    document.getElementById('todayDisplay').textContent = `${hijriStr} | ${masehiStr}`;

    document.getElementById('userName').textContent = session.nama || 'User';
    document.getElementById('userRole').textContent = (session.role || 'Role').replace(/_/g, ' ').toUpperCase();

    const reminderCard = document.getElementById('attendanceReminderCard');
    if (reminderCard) {
        reminderCard.hidden = session.role === 'superadmin' || !session.lembaga_id;
    }

    if (session.role === 'superadmin') {
        const navAdmin = document.querySelector('.nav-admin-only');
        if (navAdmin) navAdmin.style.display = 'flex';
    }

    const menuToggle = document.getElementById('menuToggle');
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');

    if (menuToggle && sidebar && overlay) {
        menuToggle.addEventListener('click', () => { sidebar.classList.toggle('open'); overlay.classList.toggle('show'); });
        overlay.addEventListener('click', () => { sidebar.classList.remove('open'); overlay.classList.remove('show'); });
    }

    const btnLogout = document.getElementById('btnLogout');
    if (btnLogout) {
        btnLogout.addEventListener('click', function() {
            showToast('Mengeluarkan akun...', 'warning', 1500);
            setTimeout(() => { Auth.logout(); }, 1000);
        });
    }
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function startClock() {
    const clockEl = document.getElementById('realTimeClock');
    function updateClock() {
        const now = new Date();
        const hours = String(now.getHours()).padStart(2, '0');
        const minutes = String(now.getMinutes()).padStart(2, '0');
        const seconds = String(now.getSeconds()).padStart(2, '0');
        clockEl.textContent = `${hours}:${minutes}:${seconds} WIB`;
    }
    updateClock();
    setInterval(updateClock, 1000);
}

// Helper: Format Hari Ini (Local Time)
function todayLocal() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ========================
   TEMA & RENDER KOMPONEN
======================== */

// Tema per lembaga berdasarkan kode (IBT hijau, TS biru, IDAD amber — sesuai urutan lama)
const LEMBAGA_THEMES = {
    IBT:  { theme: 'lc-green', icon: 'school',        chart: '#10b981' },
    TS:   { theme: 'lc-blue',  icon: 'book-open',     chart: '#0284c7' },
    IDAD: { theme: 'lc-amber', icon: 'graduation-cap', chart: '#f59e0b' }
};
const FALLBACK_THEMES = [
    { theme: 'lc-teal',  icon: 'building-2',    chart: '#14b8a6' },
    { theme: 'lc-green', icon: 'school',        chart: '#10b981' },
    { theme: 'lc-blue',  icon: 'book-open',     chart: '#0284c7' },
    { theme: 'lc-amber', icon: 'graduation-cap', chart: '#f59e0b' }
];

// --- Kartu Lembaga dengan Donut Ring ---
function renderLembagaStats(results) {
    const grid = document.getElementById('lembagaStatsGrid');
    const chartCard = document.getElementById('chartCard');
    if (!grid) return;

    if (!results || results.length === 0) {
        grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;padding:40px 0;">Tidak ada data</div>';
        if (chartCard) chartCard.style.display = 'none';
        return;
    }
    if (chartCard) chartCard.style.display = '';

    grid.innerHTML = results.map(r => `
        <div class="lembaga-card ${r.theme}">
            <div class="lembaga-card-header">
                <div class="lembaga-icon"><i data-lucide="${r.icon}"></i></div>
                <h3>${r.kode} - ${r.nama}</h3>
            </div>
            <div class="lembaga-card-body">
                <div class="donut-wrap">
                    <svg viewBox="0 0 100 100">
                        <circle class="donut-bg" cx="50" cy="50" r="42"></circle>
                        <circle class="donut-fill" cx="50" cy="50" r="42" data-persen="${r.persentase}"></circle>
                    </svg>
                    <div class="donut-center">
                        <span class="dc-value">${r.persentase}%</span>
                        <span class="dc-label">Kehadiran</span>
                    </div>
                </div>
                <div class="lstat-list">
                    <div class="lstat-row">
                        <i data-lucide="users"></i>
                        <span class="lr-value">${r.totalGuru}</span>
                        <span class="lr-label">Total Guru</span>
                    </div>
                    <div class="lstat-row">
                        <i data-lucide="user-check"></i>
                        <span class="lr-value">${r.hadirCount}</span>
                        <span class="lr-label">Hadir Bulan Ini</span>
                    </div>
                    <div class="lstat-row">
                        <i data-lucide="calendar-check"></i>
                        <span class="lr-value">${r.effectiveDays}</span>
                        <span class="lr-label">Hari Kerja</span>
                    </div>
                </div>
            </div>
        </div>
    `).join('');

    if (typeof lucide !== 'undefined') lucide.createIcons();

    // Animasi donut mengisi
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            grid.querySelectorAll('.donut-fill').forEach(c => {
                const p = parseFloat(c.dataset.persen);
                c.style.strokeDashoffset = 264 - (264 * p / 100);
            });
        });
    });
}

// --- Chart.js: Perbandingan Antar Lembaga ---
function renderLembagaChart(results) {
    const canvas = document.getElementById('lembagaChart');
    if (!canvas || typeof Chart === 'undefined') return;

    if (lembagaChartInstance) lembagaChartInstance.destroy();

    lembagaChartInstance = new Chart(canvas, {
        type: 'bar',
        data: {
            labels: results.map(r => r.kode),
            datasets: [{
                data: results.map(r => r.persentase),
                backgroundColor: results.map(r => r.chart),
                borderRadius: 10,
                barThickness: 26
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: {
                    max: 100,
                    grid: { color: 'rgba(6,78,59,0.06)' },
                    ticks: { callback: v => v + '%', color: '#64748b', font: { family: 'Poppins' } }
                },
                y: {
                    grid: { display: false },
                    ticks: { color: '#1e293b', font: { family: 'Poppins', weight: '600', size: 13 } }
                }
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: '#065f46',
                    padding: 12,
                    cornerRadius: 10,
                    titleFont: { family: 'Poppins' },
                    bodyFont: { family: 'Poppins' },
                    callbacks: {
                        title: (items) => results[items[0].dataIndex].namaLengkap,
                        label: (ctx) => ` Kehadiran: ${ctx.parsed.x}%`
                    }
                }
            }
        }
    });
}

// --- Segmented Bar: Statistik Status Bulan Ini ---
function renderMonthlyStats(counts) {
    const c = { hadir: 0, sakit: 0, izin: 0, alpha: 0, ...(counts || {}) };
    const total = c.hadir + c.sakit + c.izin + c.alpha;

    document.getElementById('segHadir').textContent = c.hadir;
    document.getElementById('segSakit').textContent = c.sakit;
    document.getElementById('segIzin').textContent  = c.izin;
    document.getElementById('segAlpha').textContent = c.alpha;

    // Nama bulan hijriyah di chip
    const h = HijriCalendar.toHijri(new Date());
    const chip = document.getElementById('statMonthChip');
    if (chip) chip.textContent = `Bulan ${h.month} H`;

    const widths = total === 0
        ? [0, 0, 0, 0]
        : [c.hadir, c.sakit, c.izin, c.alpha].map(v => (v / total) * 100);

    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            document.querySelectorAll('#segBar .seg-seg').forEach((seg, i) => {
                seg.style.width = widths[i] + '%';
            });
        });
    });
}

// --- Kartu Absensi Hari Ini ---
function renderTodayAbsensi(hadir, total) {
    const persen = total > 0 ? Math.round((hadir / total) * 100) : 0;

    const chip = document.getElementById('todayDateChip');
    if (chip) {
        const now = new Date();
        const bulanNama = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
        chip.textContent = `${now.getDate()} ${bulanNama[now.getMonth()]} ${now.getFullYear()}`;
    }

    document.getElementById('todayHadir').textContent = hadir;
    document.getElementById('todayTotal').textContent = total;
    document.getElementById('todayPersen').textContent = persen + '%';

    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            const fill = document.getElementById('todayFill');
            if (fill) fill.style.width = persen + '%';
        });
    });
}

function getHijriAttendancePeriod(today) {
    const todayDate = new Date(today);
    todayDate.setHours(0, 0, 0, 0);
    const endDate = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;
    const fallbackHijri = HijriCalendar.toHijriAlgorithm(todayDate);

    if (!fallbackHijri) {
        throw new Error('Tanggal Hijriyah hari ini tidak dapat ditentukan');
    }

    const manualEntry = (HijriCalendar.manualCalendar || [])
        .filter(entry =>
            Number(entry.bulan_hijri) === fallbackHijri.month &&
            Number(entry.tahun_hijri) === fallbackHijri.year &&
            entry.tanggal_mulai <= endDate
        )
        .sort((a, b) => a.tanggal_mulai.localeCompare(b.tanggal_mulai))
        .pop();

    let hijri;
    let startDateObj;
    if (manualEntry) {
        const manualStart = new Date(`${manualEntry.tanggal_mulai}T00:00:00`);
        const manualDay = Math.round((todayDate - manualStart) / 86400000) + 1;
        if (manualDay >= 1 && manualDay <= 30) {
            hijri = {
                day: manualDay,
                month: Number(manualEntry.bulan_hijri),
                year: Number(manualEntry.tahun_hijri)
            };
            startDateObj = manualStart;
        }
    }

    if (!hijri) {
        hijri = fallbackHijri;
        startDateObj = new Date(todayDate);
        startDateObj.setDate(startDateObj.getDate() - hijri.day + 1);
    }

    const startDate = `${startDateObj.getFullYear()}-${String(startDateObj.getMonth() + 1).padStart(2, '0')}-${String(startDateObj.getDate()).padStart(2, '0')}`;
    return { startDate, endDate, hijri };
}

async function loadAttendanceReminder(session) {
    const card = document.getElementById('attendanceReminderCard');
    if (!card || session.role === 'superadmin' || !session.lembaga_id) return;

    const today = new Date();
    const { startDate, endDate, hijri } = getHijriAttendancePeriod(today);
    const localDateString = date =>
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const formatDate = (dateStr, options) =>
        new Date(`${dateStr}T00:00:00`).toLocaleDateString('id-ID', options);
    const hijriMonthName = HijriCalendar.monthNames[hijri.month - 1];
    const dateLabel = `Periode 1–${hijri.day} ${hijriMonthName} ${hijri.year} H`;
    document.getElementById('attendanceReminderDate').textContent = dateLabel;

    const renderStatus = ({ variant, badge, message, counts, percent, items = [], emptyMessage }) => {
        card.classList.remove('status-loading', 'status-pending', 'status-partial', 'status-complete', 'status-off', 'status-error');
        card.classList.add(`status-${variant}`);
        document.getElementById('attendanceReminderBadge').textContent = badge;
        document.getElementById('attendanceReminderMessage').textContent = message;
        document.getElementById('attendanceReminderCounts').textContent = counts;

        const progress = document.getElementById('attendanceReminderProgress');
        progress.style.width = `${percent}%`;
        progress.parentElement.setAttribute('aria-valuenow', String(percent));

        const list = document.getElementById('attendanceReminderList');
        list.replaceChildren();
        if (items.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'reminder-list-empty';
            empty.textContent = emptyMessage || 'Tidak ada tanggal yang perlu ditindaklanjuti.';
            list.appendChild(empty);
            return;
        }

        items.forEach(item => {
            const row = document.createElement('div');
            row.className = 'reminder-item';

            const details = document.createElement('div');
            details.className = 'reminder-item-details';

            const date = document.createElement('strong');
            date.textContent = item.dateLabel;
            details.appendChild(date);

            const counts = document.createElement('span');
            counts.textContent = `${item.rombelComplete}/${item.rombelTotal} rombel · ${item.slotsRecorded}/${item.slotTotal} slot tercatat`;
            details.appendChild(counts);

            const badge = document.createElement('span');
            badge.className = `reminder-item-badge ${item.slotsRecorded > 0 ? 'is-partial' : 'is-pending'}`;
            badge.textContent = item.slotsRecorded > 0 ? 'Sebagian' : 'Belum diisi';
            details.appendChild(badge);

            const action = document.createElement('a');
            action.className = 'btn btn-primary reminder-date-action';
            action.href = `absen.html?tanggal=${encodeURIComponent(item.date)}`;
            action.textContent = item.slotsRecorded > 0 ? 'Lanjutkan' : 'Isi Absensi';

            row.append(details, action);
            list.appendChild(row);
        });
    };

    try {
        const { data: rombelData, error: rombelError } = await db.from('rombel')
            .select('id')
            .eq('lembaga_id', session.lembaga_id);
        if (rombelError) throw rombelError;

        const rombelIds = (rombelData || []).map(rombel => rombel.id);
        if (rombelIds.length === 0) {
            renderStatus({
                variant: 'pending',
                badge: 'Belum ada jadwal',
                message: 'Belum ada rombel untuk lembaga ini',
                counts: 'Periksa data rombel dan jadwal lembaga',
                percent: 0,
                emptyMessage: 'Tidak ada jadwal yang dapat diperiksa.'
            });
            return;
        }

        const fetchAllPages = async queryFactory => {
            const rows = [];
            const pageSize = 1000;
            for (let offset = 0; ; offset += pageSize) {
                const { data, error } = await queryFactory().range(offset, offset + pageSize - 1);
                if (error) throw error;
                const page = data || [];
                rows.push(...page);
                if (page.length < pageSize) return rows;
            }
        };

        const [jadwalRows, absenRows, liburResult, ujianResult, ujianJadwalResult] = await Promise.all([
            fetchAllPages(() => db.from('jadwal')
                .select('id, rombel_id, hari')
                .in('rombel_id', rombelIds)
                .order('id')),
            fetchAllPages(() => db.from('absen')
                .select('rombel_id, tanggal, jadwal_id')
                .gte('tanggal', startDate)
                .lte('tanggal', endDate)
                .in('rombel_id', rombelIds)
                .order('tanggal')
                .order('jadwal_id')),
            db.from('hari_libur')
                .select('tanggal, lembaga_id')
                .gte('tanggal', startDate)
                .lte('tanggal', endDate)
                .or(`lembaga_id.is.null,lembaga_id.eq.${session.lembaga_id}`),
            db.from('hari_ujian')
                .select('tanggal_mulai, tanggal_selesai, lembaga_id')
                .lte('tanggal_mulai', endDate)
                .gte('tanggal_selesai', startDate)
                .or(`lembaga_id.is.null,lembaga_id.eq.${session.lembaga_id}`),
            db.from('jadwal_ujian')
                .select('tanggal')
                .eq('lembaga_id', session.lembaga_id)
                .gte('tanggal', startDate)
                .lte('tanggal', endDate)
        ]);
        if (liburResult.error) throw liburResult.error;
        if (ujianResult.error) throw ujianResult.error;
        if (ujianJadwalResult.error) throw ujianJadwalResult.error;

        const schedulesByWeekday = new Map();
        jadwalRows.forEach(jadwal => {
            if (!schedulesByWeekday.has(jadwal.hari)) schedulesByWeekday.set(jadwal.hari, new Map());
            const rombelCounts = schedulesByWeekday.get(jadwal.hari);
            rombelCounts.set(jadwal.rombel_id, (rombelCounts.get(jadwal.rombel_id) || 0) + 1);
        });
        const attendanceByDate = new Map();
        absenRows.forEach(absen => {
            if (!attendanceByDate.has(absen.tanggal)) attendanceByDate.set(absen.tanggal, new Map());
            const rombelCounts = attendanceByDate.get(absen.tanggal);
            rombelCounts.set(absen.rombel_id, (rombelCounts.get(absen.rombel_id) || 0) + 1);
        });

        const dayNames = { 6: 'Sabtu', 0: 'Ahad', 1: 'Senin', 2: 'Selasa', 3: 'Rabu', 4: 'Kamis' };
        const holidays = new Set((liburResult.data || [])
            .filter(day => !day.lembaga_id || day.lembaga_id === session.lembaga_id)
            .map(day => day.tanggal));
        const exams = (ujianResult.data || []).filter(exam =>
            !exam.lembaga_id || exam.lembaga_id === session.lembaga_id
        );
        const scheduledExamDates = new Set((ujianJadwalResult.data || []).map(exam => exam.tanggal));

        const scheduledDays = [];
        let currentDate = new Date(`${startDate}T00:00:00`);
        const lastDate = new Date(`${endDate}T00:00:00`);
        while (currentDate <= lastDate) {
            const date = localDateString(currentDate);
            const weekday = currentDate.getDay();
            const dayName = dayNames[weekday];
            const isExam = exams.some(exam =>
                date >= exam.tanggal_mulai && date <= exam.tanggal_selesai
            ) || scheduledExamDates.has(date);
            if (weekday !== 5 && !holidays.has(date) && !isExam && dayName) {
                const schedules = schedulesByWeekday.get(dayName);
                if (schedules && schedules.size > 0) {
                    const attendance = attendanceByDate.get(date) || new Map();
                    let rombelTotal = 0;
                    let rombelComplete = 0;
                    let slotTotal = 0;
                    let slotsRecorded = 0;

                    schedules.forEach((scheduleCount, rombelId) => {
                        rombelTotal++;
                        slotTotal += scheduleCount;
                        const recorded = Math.min(attendance.get(rombelId) || 0, scheduleCount);
                        slotsRecorded += recorded;
                        if (recorded === scheduleCount) rombelComplete++;
                    });

                    const hijriDay = Math.round(
                        (currentDate - new Date(`${startDate}T00:00:00`)) / 86400000
                    ) + 1;
                    scheduledDays.push({
                        date,
                        dateLabel: `${hijriDay} ${hijriMonthName} ${hijri.year} H · ${formatDate(date, {
                            weekday: 'long',
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric'
                        })} Masehi`,
                        rombelTotal,
                        rombelComplete,
                        slotTotal,
                        slotsRecorded
                    });
                }
            }
            currentDate.setDate(currentDate.getDate() + 1);
        }

        const incompleteDays = scheduledDays.filter(day => day.slotsRecorded < day.slotTotal);
        const totalSlots = scheduledDays.reduce((sum, day) => sum + day.slotTotal, 0);
        const totalSlotsRecorded = scheduledDays.reduce((sum, day) => sum + day.slotsRecorded, 0);
        const completeDays = scheduledDays.length - incompleteDays.length;
        const percent = totalSlots > 0 ? Math.round((totalSlotsRecorded / totalSlots) * 100) : 0;
        const summaryCounts = `${completeDays}/${scheduledDays.length} tanggal terjadwal lengkap · ${incompleteDays.length} perlu dilengkapi`;

        if (scheduledDays.length === 0) {
            renderStatus({
                variant: 'off',
                badge: 'Belum ada jadwal',
                message: 'Tidak ada jadwal absensi bulan ini',
                counts: 'Tidak ada tanggal dengan jadwal aktif dari awal bulan sampai hari ini',
                percent: 0,
                emptyMessage: 'Tidak ada tanggal yang perlu ditindaklanjuti.'
            });
        } else if (incompleteDays.length === 0) {
            renderStatus({
                variant: 'complete',
                badge: 'Lengkap',
                message: 'Semua absensi terjadwal bulan ini sudah lengkap',
                counts: `${summaryCounts} · ${totalSlotsRecorded}/${totalSlots} slot tercatat`,
                percent,
                emptyMessage: 'Tidak ada tanggal yang perlu ditindaklanjuti.'
            });
        } else if (totalSlotsRecorded > 0) {
            renderStatus({
                variant: 'partial',
                badge: `${incompleteDays.length} tanggal perlu`,
                message: 'Ada tanggal absensi yang belum lengkap',
                counts: `${summaryCounts} · ${totalSlotsRecorded}/${totalSlots} slot tercatat`,
                percent,
                items: incompleteDays
            });
        } else {
            renderStatus({
                variant: 'pending',
                badge: `${incompleteDays.length} tanggal belum`,
                message: 'Belum ada absensi yang tercatat bulan ini',
                counts: `${summaryCounts} · 0/${totalSlots} slot tercatat`,
                percent: 0,
                items: incompleteDays
            });
        }
    } catch (error) {
        console.error('Gagal memuat pengingat absensi:', error);
        renderStatus({
            variant: 'error',
            badge: 'Gagal dimuat',
            message: 'Status absensi tidak dapat dimuat',
            counts: error.message || 'Terjadi kesalahan saat mengambil data',
            percent: 0,
            emptyMessage: 'Coba muat ulang halaman untuk melihat daftar tanggal.'
        });
        showToast('Gagal memuat pengingat absensi: ' + error.message, 'error');
    }
}

// --- Mini Stat Tiles (total gabungan) ---
function renderMiniStats(overall) {
    const o = { totalGuru: 0, hadirBulanIni: 0, hariKerja: 0, persentase: 0, ...(overall || {}) };
    document.getElementById('msTotalGuru').textContent  = o.totalGuru;
    document.getElementById('msHadirBulan').textContent = o.hadirBulanIni;
    document.getElementById('msHariKerja').textContent  = o.hariKerja;
    document.getElementById('msPersen').textContent     = o.persentase + '%';
}

/* ========================
   LOAD DATA DASHBOARD
======================== */
async function loadDashboardData(session) {
    try {
        const todayHijri = HijriCalendar.toHijri(new Date());
        const bulanTarget = todayHijri.month;
        const tahunTarget = todayHijri.year;

        const baseDate = new Date(2024, 6, 8); 
        const targetMonths = (tahunTarget - 1446) * 12 + (bulanTarget - 1);
        const approxDays = targetMonths * 29.53059;
        
        const midDateMasehi = new Date(baseDate.getTime() + approxDays * 24 * 60 * 60 * 1000);
        const startDateMasehi = new Date(midDateMasehi.getTime() - 20 * 24 * 60 * 60 * 1000);
        
        const formatD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const startStr = formatD(startDateMasehi);
        const endStr = todayLocal();

        const isScopedAdmin = Auth.isLembagaAdmin(session);
        let lembagaQuery = db.from('lembaga').select('*').order('kode');
        let guruQuery = db.from('guru').select('id, lembaga_id');
        let liburQuery = db.from('hari_libur').select('tanggal, lembaga_id');
        let hariUjianQuery = db.from('hari_ujian').select('tanggal_mulai, tanggal_selesai, lembaga_id')
            .lte('tanggal_mulai', endStr)
            .gte('tanggal_selesai', startStr);
        let jadwalUjianQuery = null;

        if (isScopedAdmin) {
            lembagaQuery = lembagaQuery.eq('id', session.lembaga_id);
            guruQuery = guruQuery.eq('lembaga_id', session.lembaga_id);
            liburQuery = liburQuery.or(`lembaga_id.is.null,lembaga_id.eq.${session.lembaga_id}`);
            hariUjianQuery = hariUjianQuery.or(`lembaga_id.is.null,lembaga_id.eq.${session.lembaga_id}`);
            jadwalUjianQuery = db.from('jadwal_ujian').select('tanggal, lembaga_id')
                .eq('lembaga_id', session.lembaga_id)
                .gte('tanggal', startStr)
                .lte('tanggal', endStr);
        } else if (session.role === 'superadmin') {
            jadwalUjianQuery = db.from('jadwal_ujian').select('tanggal, lembaga_id')
                .gte('tanggal', startStr)
                .lte('tanggal', endStr);
        } else if (session.lembaga_id) {
            jadwalUjianQuery = db.from('jadwal_ujian').select('tanggal, lembaga_id')
                .eq('lembaga_id', session.lembaga_id)
                .gte('tanggal', startStr)
                .lte('tanggal', endStr);
        }

        const jadwalUjianPromise = jadwalUjianQuery || Promise.resolve({ data: [], error: null });
        const [lembagaRes, guruRes, liburRes, hariUjianRes, jadwalUjianRes] = await Promise.all([
            lembagaQuery,
            guruQuery,
            liburQuery,
            hariUjianQuery,
            jadwalUjianPromise
        ]);
        const failedResult = [lembagaRes, guruRes, liburRes, hariUjianRes, jadwalUjianRes]
            .find(result => result.error);
        if (failedResult) throw failedResult.error;

        const lembagaData = lembagaRes.data || [];
        const guruData = guruRes.data || [];
        const guruIds = guruData.map(guru => guru.id);
        let absenData = [];
        if (!isScopedAdmin || guruIds.length > 0) {
            let absenQuery = db.from('absen').select('guru_id, status, tanggal')
                .gte('tanggal', startStr).lte('tanggal', endStr);
            if (isScopedAdmin) absenQuery = absenQuery.in('guru_id', guruIds);
            const absenRes = await absenQuery;
            if (absenRes.error) throw absenRes.error;
            absenData = absenRes.data || [];
        }

        const liburData = liburRes.data || [];
        const hariUjianData = hariUjianRes.data || [];
        const jadwalUjianData = jadwalUjianRes.data || [];

        // Pre-index absen per tanggal (biar loop ringan)
        const absenByDate = {};
        absenData.forEach(a => {
            if (!absenByDate[a.tanggal]) absenByDate[a.tanggal] = [];
            absenByDate[a.tanggal].push(a);
        });

        // Kumpulan tanggal valid bulan hijriyah ini (bukan Jumat)
        const monthDates = [];
        let loopDate = new Date(startDateMasehi);
        while (loopDate <= new Date()) {
            const h = HijriCalendar.toHijri(loopDate);
            if (h.month === bulanTarget && h.year === tahunTarget && loopDate.getDay() !== 5) {
                monthDates.push(formatD(loopDate));
            }
            loopDate.setDate(loopDate.getDate() + 1);
        }

        const results = [];
        let globalHadirBulan = 0;
        let globalMaxPossible = 0;
        let globalHariKerja = 0;

        lembagaData.forEach((lembaga, index) => {
            const guruLembaga = guruData.filter(g => g.lembaga_id === lembaga.id);
            const totalGuru = guruLembaga.length;
            const guruIds = new Set(guruLembaga.map(g => g.id));

            // Hitung Hari Kerja & Hadir (dengan pengecekan Hari Libur)
            let effectiveDays = 0;
            let hadirCount = 0;

            monthDates.forEach(dateStr => {
                const isLibur = liburData.some(l =>
                    l.tanggal === dateStr && (!l.lembaga_id || l.lembaga_id === lembaga.id)
                );
                const isHariUjian = hariUjianData.some(day =>
                    (!day.lembaga_id || day.lembaga_id === lembaga.id) &&
                    dateStr >= day.tanggal_mulai && dateStr <= day.tanggal_selesai
                );
                const isJadwalUjian = jadwalUjianData.some(exam =>
                    exam.lembaga_id === lembaga.id && exam.tanggal === dateStr
                );
                if (isLibur || isHariUjian || isJadwalUjian) return;

                effectiveDays++;
                (absenByDate[dateStr] || []).forEach(a => {
                    if (a.status === 'hadir' && guruIds.has(a.guru_id)) hadirCount++;
                });
            });

            const maxAttendance = totalGuru * effectiveDays;
            const persentase = maxAttendance > 0 ? Math.round((hadirCount / maxAttendance) * 100) : 0;

            const t = LEMBAGA_THEMES[lembaga.kode] || FALLBACK_THEMES[index % FALLBACK_THEMES.length];

            results.push({
                kode: lembaga.kode,
                nama: lembaga.nama.replace('MMU ', ''),
                namaLengkap: `${lembaga.kode} - ${lembaga.nama.replace('MMU ', '')}`,
                totalGuru,
                hadirCount,
                effectiveDays,
                persentase,
                theme: t.theme,
                icon: t.icon,
                chart: t.chart
            });

            globalHadirBulan += hadirCount;
            globalMaxPossible += maxAttendance;
            globalHariKerja = Math.max(globalHariKerja, effectiveDays);
        });

        // === 1. Kartu lembaga (donut) + chart perbandingan ===
        renderLembagaStats(results);
        renderLembagaChart(results);

        // === 2. Segmented bar: hitung semua status di bulan hijriyah ini ===
        const statusCounts = { hadir: 0, sakit: 0, izin: 0, alpha: 0 };
        const monthDateSet = new Set(monthDates);
        absenData.forEach(a => {
            if (monthDateSet.has(a.tanggal) && statusCounts.hasOwnProperty(a.status)) {
                statusCounts[a.status]++;
            }
        });
        renderMonthlyStats(statusCounts);

        // === 3. Absensi hari ini ===
        const todayStr = todayLocal();
        const hadirToday = (absenByDate[todayStr] || []).filter(a => a.status === 'hadir').length;
        renderTodayAbsensi(hadirToday, guruData.length);

        // === 4. Mini stat tiles (gabungan semua lembaga) ===
        renderMiniStats({
            totalGuru: guruData.length,
            hadirBulanIni: globalHadirBulan,
            hariKerja: globalHariKerja,
            persentase: globalMaxPossible > 0 ? Math.round((globalHadirBulan / globalMaxPossible) * 100) : 0
        });

    } catch (error) {
        console.error('Error:', error.message);
        showToast('Gagal memuat data dashboard', 'error');
    }
}