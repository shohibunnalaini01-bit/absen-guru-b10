// js/rekap.js
// Rekap Laporan — SEMUA STATUS DIHITUNG PER JAM (slot), kecuali HK (per hari)
// - HK        = hari kerja efektif (bukan Jumat/libur/ujian atau hari tanpa kelas terpilih)
// - Jam       = jumlah jam selama hari kerja (slot kelas terpilih × hari efektif)
// - Hadir     = jumlah record absen berstatus hadir (tanpa jam tambahan pengganti)
// - Tambahan  = jumlah jam saat guru menggantikan guru lain
// - Sakit/Izin/Alpha = jumlah record absen berstatus tsb (per jam juga)
// - Persentase = Jam Hadir ÷ Jam Selama HK

document.addEventListener('DOMContentLoaded', async function() {
    await HijriCalendar.ready;

    const session = Auth.getSession();
    if (!session) { window.location.href = 'login.html'; return; }

    if (session.role.startsWith('pengabsen_')) {
        window.location.href = 'absen.html';
        return;
    }

    initUI(session);

    try {
        await loadLembagaDropdown(session);
        await setupRekapClassFilter(session);
        setBulanIni();
        await loadRekap();

        document.getElementById('btnTampilkan').addEventListener('click', loadRekap);
        document.getElementById('btnBulanIni').addEventListener('click', async () => {
            setBulanIni();
            await loadRekap();
        });
        document.getElementById('btnExportCsv').addEventListener('click', exportCsv);
        document.getElementById('btnSalinTeks').addEventListener('click', salinTeks);
        document.getElementById('btnCopyGambar').addEventListener('click', copyGambar);

        document.addEventListener('click', function(e) {
            const tr = e.target.closest('#rekapTable tr[data-guru]');
            if (tr) showDetailGuru(tr.dataset.guru);
        });

        if (Auth.isLembagaAdmin(session)) await setupExamRecap(session);
    } finally {
        AppLoading.hide();
    }
});

/* ========================
   INIT UI
======================== */
function initUI(session) {
    const today = new Date();
    const masehiStr = `${['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'][today.getDay()]}, ${today.getDate()} ${['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'][today.getMonth()]} ${today.getFullYear()}`;
    const hijriStr = HijriCalendar.format(today);

    document.getElementById('hijriSidebar').textContent = hijriStr;
    document.getElementById('gregorianSidebar').textContent = masehiStr;
    document.getElementById('todayDisplay').textContent = `${hijriStr} | ${masehiStr}`;
    document.getElementById('userName').textContent = session.nama || 'User';
    document.getElementById('userRole').textContent = (session.role || '').replace(/_/g, ' ').toUpperCase();

    if (session.role === 'superadmin') {
        const navAdmin = document.querySelector('.nav-admin-only');
        if (navAdmin) navAdmin.style.display = 'flex';
        document.querySelectorAll('.lembaga-select-wrapper').forEach(el => el.style.display = 'block');
    }

    const menuToggle = document.getElementById('menuToggle');
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    if (menuToggle && sidebar && overlay) {
        menuToggle.addEventListener('click', () => { sidebar.classList.toggle('open'); overlay.classList.toggle('show'); });
        overlay.addEventListener('click', () => { sidebar.classList.remove('open'); overlay.classList.remove('show'); });
    }

    const cardBody = document.querySelector('#rekapCard .card-body');
    if (cardBody && !cardBody.querySelector('.rekap-hint')) {
        const hint = document.createElement('p');
        hint.className = 'rekap-hint';
        hint.innerHTML = '<i data-lucide="mouse-pointer-click"></i> Klik baris guru untuk melihat rincian absensi per tanggal & jam';
        cardBody.prepend(hint);
    }

    document.getElementById('btnLogout').addEventListener('click', function() {
        showToast('Mengeluarkan akun...', 'warning', 1500);
        setTimeout(() => { Auth.logout(); }, 1000);
    });

    lucide.createIcons();
}

/* ========================
   HELPERS
======================== */
const DAY_MS = 86400000;
const DAY_NAME = { 0: 'Ahad', 1: 'Senin', 2: 'Selasa', 3: 'Rabu', 4: 'Kamis', 6: 'Sabtu' };

function toLocalDateStr(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatTanggalShort(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

function setRekapLoading(isLoading) {
    const btnTampil = document.getElementById('btnTampilkan');
    const btnBulan = document.getElementById('btnBulanIni');

    if (!btnTampil.dataset.origHtml) btnTampil.dataset.origHtml = btnTampil.innerHTML;
    if (!btnBulan.dataset.origHtml) btnBulan.dataset.origHtml = btnBulan.innerHTML;

    btnTampil.disabled = isLoading;
    btnBulan.disabled = isLoading;
    btnTampil.innerHTML = isLoading
        ? '<i data-lucide="loader-2" class="spin-icon"></i> Memuat...'
        : btnTampil.dataset.origHtml;
    lucide.createIcons();
}

// Ambil SEMUA baris — paginate otomatis, kebal limit 1000 Supabase
async function fetchAllRows(baseQuery, pageSize = 1000) {
    let all = [];
    let from = 0;
    while (true) {
        const { data, error } = await baseQuery.range(from, from + pageSize - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        all = all.concat(data);
        if (data.length < pageSize) break;
        from += pageSize;
    }
    return all;
}

// Rentang masehi bulan hijriyah (kalender manual admin → fallback algoritma)
function getHijriMonthRange(month, year) {
    const baseDate = new Date(2024, 6, 8);
    const targetMonths = (year - 1446) * 12 + (month - 1);
    const approxDays = targetMonths * 29.53059;
    const mid = new Date(baseDate.getTime() + approxDays * DAY_MS);

    let start = new Date(mid.getTime() - 25 * DAY_MS);
    let end = new Date(mid.getTime() + 25 * DAY_MS);

    let guard = 0;
    while (guard++ < 45) {
        const h = HijriCalendar.toHijri(start);
        if (h && h.month === month && h.year === year) break;
        start = new Date(start.getTime() + DAY_MS);
    }
    guard = 0;
    while (guard++ < 45) {
        const h = HijriCalendar.toHijri(end);
        if (h && h.month === month && h.year === year) break;
        end = new Date(end.getTime() - DAY_MS);
    }
    return { start, end };
}

function setBulanIni() {
    const today = new Date();
    const h = HijriCalendar.toHijri(today);
    const { start, end } = getHijriMonthRange(h.month, h.year);

    document.getElementById('rekapStart').value = toLocalDateStr(start);
    document.getElementById('rekapEnd').value = toLocalDateStr(end);
    document.getElementById('rekapRangeChip').textContent =
        `${HijriCalendar.monthNames[h.month - 1]} ${h.year} H`;
}

function escapeExamHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
}

function setExamRecapMonth() {
    const today = new Date();
    const hijri = HijriCalendar.toHijri(today);
    const { start, end } = getHijriMonthRange(hijri.month, hijri.year);
    document.getElementById('rekapUjianStart').value = toLocalDateStr(start);
    document.getElementById('rekapUjianEnd').value = toLocalDateStr(end);
    updateExamRecapRangeLabel();
}

function updateExamRecapRangeLabel() {
    const start = document.getElementById('rekapUjianStart').value;
    const end = document.getElementById('rekapUjianEnd').value;
    document.getElementById('rekapUjianRangeChip').textContent = start && end
        ? `${formatTanggalShort(start)} – ${formatTanggalShort(end)}`
        : 'Pilih rentang tanggal';
}

function setExamRecapLoading(isLoading) {
    const button = document.getElementById('btnTampilkanUjian');
    button.disabled = isLoading;
    button.innerHTML = isLoading
        ? '<i data-lucide="loader-2" class="spin-icon"></i> Memuat...'
        : '<i data-lucide="search"></i> Tampilkan';
    lucide.createIcons();
}

async function setupExamRecap(session) {
    const modeNav = document.getElementById('rekapModeNav');
    if (!modeNav || !Auth.isLembagaAdmin(session)) return;

    modeNav.hidden = false;
    modeNav.addEventListener('click', event => {
        const button = event.target.closest('[data-rekap-mode]');
        if (!button) return;
        const showExam = button.dataset.rekapMode === 'ujian';
        document.getElementById('rekapKbmView').hidden = showExam;
        document.getElementById('rekapUjianView').hidden = !showExam;
        modeNav.querySelectorAll('.rekap-mode-btn').forEach(item =>
            item.classList.toggle('active', item === button)
        );
    });

    setExamRecapMonth();
    document.getElementById('btnTampilkanUjian').addEventListener('click', () => loadExamRecap(session));
    document.getElementById('btnBulanIniUjian').addEventListener('click', async () => {
        setExamRecapMonth();
        await loadExamRecap(session);
    });
    document.getElementById('btnExportCsvUjian').addEventListener('click', exportExamCsv);
    document.getElementById('btnSalinTeksUjian').addEventListener('click', copyExamText);
    document.getElementById('btnCopyGambarUjian').addEventListener('click', copyExamImage);
    await loadExamRecap(session);
}

function examSlotData(record, slotNumber, teachersById, teacherStats) {
    const type = record?.[`mumtahin${slotNumber}_tipe`];
    if (type === 'guru' && record[`mumtahin${slotNumber}_guru_id`]) {
        const guruId = record[`mumtahin${slotNumber}_guru_id`];
        const guru = teachersById.get(guruId);
        if (teacherStats.has(guruId)) {
            const stats = teacherStats.get(guruId);
            stats.total++;
            const status = record[`mumtahin${slotNumber}_status`];
            if (Object.prototype.hasOwnProperty.call(stats, status)) stats[status]++;
        }
        return {
            name: guru?.nama || 'Guru tidak ditemukan',
            status: record[`mumtahin${slotNumber}_status`] || '-',
            type: 'guru'
        };
    }
    if (type === 'silang') {
        return {
            name: record[`mumtahin${slotNumber}_nama_silang`] || 'Nama tidak tersedia',
            status: '-',
            type: 'silang'
        };
    }
    return { name: record ? '-' : 'Belum diinput', status: '-', type: 'kosong' };
}

async function loadExamRecap(session) {
    if (!Auth.isLembagaAdmin(session)) return;
    const start = document.getElementById('rekapUjianStart').value;
    const end = document.getElementById('rekapUjianEnd').value;
    if (!start || !end) {
        showToast('Isi rentang tanggal rekap ujian', 'warning');
        return;
    }
    if (start > end) {
        showToast('Tanggal mulai harus sebelum tanggal selesai', 'warning');
        return;
    }

    updateExamRecapRangeLabel();
    setExamRecapLoading(true);
    const historyBody = document.getElementById('rekapUjianHistoryTable');
    const summaryBody = document.getElementById('rekapUjianMumtahinTable');
    historyBody.innerHTML = '<tr><td colspan="6" class="empty-state">Memuat riwayat ujian...</td></tr>';
    summaryBody.innerHTML = '<tr><td colspan="7" class="empty-state">Memuat rekap mumtahin...</td></tr>';
    lastExamHistoryRows = [];
    lastExamMumtahinStats = [];

    try {
        const selectedClassSet = new Set(getSelectedRekapClassIds());
        const [attendance, teachers] = await Promise.all([
            fetchAllRows(db.from('absen_ujian')
                .select('ruang_id, lembaga_id, tanggal, mumtahin1_tipe, mumtahin1_guru_id, mumtahin1_nama_silang, mumtahin1_status, mumtahin2_tipe, mumtahin2_guru_id, mumtahin2_nama_silang, mumtahin2_status')
                .eq('lembaga_id', session.lembaga_id)
                .gte('tanggal', start)
                .lte('tanggal', end)
                .order('tanggal')
                .order('ruang_id')),
            fetchAllRows(db.from('guru').select('id, nama, lembaga_id')
                .eq('lembaga_id', session.lembaga_id)
                .order('nama'))
        ]);

        const roomIds = [...new Set(attendance.map(record => record.ruang_id).filter(Boolean))];
        const rooms = roomIds.length
            ? await fetchAllRows(db.from('ruang_ujian')
                .select('id, nama_ruang, kelas_ids')
                .eq('lembaga_id', session.lembaga_id)
                .in('id', roomIds))
            : [];
        const roomClassIds = [...new Set(rooms.flatMap(room =>
            Array.isArray(room.kelas_ids) ? room.kelas_ids : []
        ))];
        const classes = roomClassIds.length
            ? await fetchAllRows(db.from('kelas')
                .select('id, nama, tingkat')
                .eq('lembaga_id', session.lembaga_id)
                .in('id', roomClassIds))
            : [];
        const classesById = new Map(classes.map(item => [item.id, item]));
        const roomsById = new Map(rooms
            .filter(room => (Array.isArray(room.kelas_ids) ? room.kelas_ids : [])
                .some(id => selectedClassSet.has(id)))
            .map(room => [room.id, room]));
        const teachersById = new Map(teachers.map(teacher => [teacher.id, teacher]));
        const teacherStats = new Map(teachers.map(teacher => [teacher.id, {
            id: teacher.id,
            nama: teacher.nama,
            total: 0,
            hadir: 0,
            izin: 0,
            sakit: 0,
            alpa: 0
        }]));
        lastExamHistoryRows = attendance
            .filter(record => roomsById.has(record.ruang_id))
            .map(record => {
            const room = roomsById.get(record.ruang_id);
            const classLabel = (Array.isArray(room.kelas_ids) ? room.kelas_ids : [])
                .filter(id => selectedClassSet.has(id))
                .map(id => classesById.get(id))
                .filter(Boolean)
                .map(item => `${item.nama}${item.tingkat ? ` (Tingkat ${item.tingkat})` : ''}`)
                .join(', ');
            const slot1 = examSlotData(record, 1, teachersById, teacherStats);
            const slot2 = examSlotData(record, 2, teachersById, teacherStats);
            return {
                date: record.tanggal,
                hijriDate: HijriCalendar.format(new Date(`${record.tanggal}T00:00:00`)),
                roomName: room.nama_ruang,
                classLabel,
                slot1,
                slot2
            };
        });
        lastExamMumtahinStats = [...teacherStats.values()]
            .filter(stats => stats.total > 0)
            .sort((a, b) => a.nama.localeCompare(b.nama));
        renderExamRecapTables();

        const period = `${formatTanggalShort(start)} – ${formatTanggalShort(end)}`;
        document.getElementById('rekapUjianReportPeriod').textContent = period;
        document.getElementById('rekapUjianRangeChip').textContent = period;
    } catch (error) {
        console.error('Gagal memuat rekap ujian:', error);
        historyBody.innerHTML = `<tr><td colspan="6" class="empty-state">Gagal memuat: ${escapeExamHtml(error.message)}</td></tr>`;
        summaryBody.innerHTML = `<tr><td colspan="7" class="empty-state">Gagal memuat: ${escapeExamHtml(error.message)}</td></tr>`;
        showToast('Gagal memuat rekap ujian: ' + error.message, 'error');
    } finally {
        setExamRecapLoading(false);
    }
}

function renderExamRecapTables() {
    const summaryBody = document.getElementById('rekapUjianMumtahinTable');
    if (lastExamMumtahinStats.length === 0) {
        summaryBody.innerHTML = '<tr><td colspan="7" class="empty-state">Belum ada data guru internal.</td></tr>';
    } else {
        summaryBody.innerHTML = lastExamMumtahinStats.map((stats, index) => `
            <tr>
                <td>${index + 1}</td>
                <td class="cell-strong">${escapeExamHtml(stats.nama)}</td>
                <td>${stats.total}</td>
                <td>${stats.hadir}</td>
                <td>${stats.izin}</td>
                <td>${stats.sakit}</td>
                <td>${stats.alpa}</td>
            </tr>
        `).join('');
    }

    const historyBody = document.getElementById('rekapUjianHistoryTable');
    if (lastExamHistoryRows.length === 0) {
        historyBody.innerHTML = '<tr><td colspan="6" class="empty-state">Belum ada penugasan ujian pada rentang tanggal ini.</td></tr>';
        return;
    }
    const renderSlotName = slot => slot.type === 'silang'
        ? `<span class="exam-cross-badge">${escapeExamHtml(slot.name)} · Mumtahin Silang — Tidak masuk rekap absensi guru internal</span>`
        : escapeExamHtml(slot.name);
    const renderStatus = slot => slot.status === '-'
        ? '-'
        : escapeExamHtml(slot.status.charAt(0).toUpperCase() + slot.status.slice(1));

    historyBody.innerHTML = lastExamHistoryRows.map(row => `
        <tr>
            <td>${escapeExamHtml(formatTanggalShort(row.date))}<small class="exam-hijri-date">${escapeExamHtml(row.hijriDate)}</small></td>
            <td><strong>${escapeExamHtml(row.roomName)}</strong><small class="exam-hijri-date">${escapeExamHtml(row.classLabel || 'Belum ada kelas')}</small></td>
            <td>${renderSlotName(row.slot1)}</td>
            <td>${renderStatus(row.slot1)}</td>
            <td>${renderSlotName(row.slot2)}</td>
            <td>${renderStatus(row.slot2)}</td>
        </tr>
    `).join('');
}

function examCsvCell(value) {
    return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function exportExamCsv() {
    if (lastExamHistoryRows.length === 0 && lastExamMumtahinStats.length === 0) {
        showToast('Belum ada data rekap ujian untuk diunduh', 'warning');
        return;
    }
    const lines = [
        ['Riwayat Ujian'].map(examCsvCell).join(';'),
        ['Tanggal', 'Hijriyah', 'Nama Ruang', 'Kelas', 'Mumtahin 1', 'Status 1', 'Mumtahin 2', 'Status 2'].map(examCsvCell).join(';'),
        ...lastExamHistoryRows.map(row => [
            row.date, row.hijriDate, row.roomName, row.classLabel,
            row.slot1.name, row.slot1.status, row.slot2.name, row.slot2.status
        ].map(examCsvCell).join(';')),
        '',
        ['Rekap Kehadiran Mumtahin Guru Lembaga'].map(examCsvCell).join(';'),
        ['Nama Guru', 'Total Tugas', 'Hadir', 'Izin', 'Sakit', 'Alpa'].map(examCsvCell).join(';'),
        ...lastExamMumtahinStats.map(stats =>
            [stats.nama, stats.total, stats.hadir, stats.izin, stats.sakit, stats.alpa].map(examCsvCell).join(';')
        )
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rekap-ujian-${document.getElementById('rekapUjianStart').value}_sd_${document.getElementById('rekapUjianEnd').value}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('CSV rekap ujian berhasil diunduh', 'success');
}

function buildExamRecapText() {
    const lines = [
        '*REKAP UJIAN*',
        `Periode: ${document.getElementById('rekapUjianRangeChip').textContent}`,
        '',
        '*Riwayat Pelaksanaan & Penugasan*'
    ];
    lastExamHistoryRows.forEach((row, index) => {
        lines.push(`${index + 1}. ${formatTanggalShort(row.date)} (${row.hijriDate})`);
        lines.push(`   ${row.roomName} · Kelas: ${row.classLabel || 'Belum ada kelas'}`);
        lines.push(`   Mumtahin 1: ${row.slot1.name} (${row.slot1.status}) · Mumtahin 2: ${row.slot2.name} (${row.slot2.status})`);
    });
    lines.push('', '*Kehadiran Mumtahin Guru Lembaga*');
    lastExamMumtahinStats.forEach(stats =>
        lines.push(`${stats.nama}: tugas ${stats.total}, hadir ${stats.hadir}, izin ${stats.izin}, sakit ${stats.sakit}, alpa ${stats.alpa}`)
    );
    return lines.join('\n');
}

async function copyExamText() {
    if (lastExamHistoryRows.length === 0 && lastExamMumtahinStats.length === 0) {
        showToast('Belum ada data rekap ujian untuk disalin', 'warning');
        return;
    }
    const text = buildExamRecapText();
    try {
        await navigator.clipboard.writeText(text);
    } catch (error) {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
    }
    showToast('Teks rekap ujian disalin', 'success');
}

async function copyExamImage() {
    if (lastExamHistoryRows.length === 0 && lastExamMumtahinStats.length === 0) {
        showToast('Belum ada data rekap ujian untuk disalin', 'warning');
        return;
    }
    const button = document.getElementById('btnCopyGambarUjian');
    button.disabled = true;
    let report;
    try {
        report = createExamRecapImageTemplate();
        document.body.appendChild(report);
        const logo = report.querySelector('img');
        await logo.decode();
        if (document.fonts?.ready) await document.fonts.ready;
        const canvas = await html2canvas(report, {
            backgroundColor: '#ffffff',
            scale: 2,
            useCORS: true,
            logging: false,
            windowWidth: report.scrollWidth,
            windowHeight: report.scrollHeight,
            scrollX: 0,
            scrollY: 0
        });
        const blob = await new Promise((resolve, reject) => canvas.toBlob(
            result => result ? resolve(result) : reject(new Error('Gagal membuat gambar PNG')),
            'image/png'
        ));
        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            showToast('Gambar rekap ujian disalin', 'success');
        } catch {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'rekap-ujian.png';
            link.click();
            URL.revokeObjectURL(url);
            showToast('Gambar diunduh karena clipboard gambar tidak tersedia', 'info');
        }
    } catch (error) {
        showToast('Gagal membuat gambar rekap ujian: ' + error.message, 'error');
    } finally {
        if (report) report.remove();
        button.disabled = false;
    }
}

function createExamRecapImageTemplate() {
    const start = document.getElementById('rekapUjianStart').value;
    const end = document.getElementById('rekapUjianEnd').value;
    const institutionName = getRekapImageInstitutionName();
    const period = document.getElementById('rekapUjianReportPeriod').textContent;
    const examDayCount = new Set(lastExamHistoryRows.map(row => row.date)).size;
    const headers = ['No', 'Nama Guru', 'Total Tugas', 'Hadir', 'Izin', 'Sakit', 'Alpa'];
    const cellStyle = 'padding:12px 10px;border:1px solid #d1d5db;text-align:center;vertical-align:middle';
    const rowsHtml = lastExamMumtahinStats.length
        ? lastExamMumtahinStats.map((stats, index) => {
            const rank = index < 3
                ? `<span class="rank-${index + 1}">${index + 1}</span>`
                : String(index + 1);
            return `
                <tr style="background:${index % 2 ? '#f3f7f5' : '#ffffff'}">
                    <td style="${cellStyle}">${rank}</td>
                    <td style="${cellStyle};text-align:left;font-weight:600">${escapeExamHtml(stats.nama)}</td>
                    <td style="${cellStyle}">${stats.total}</td>
                    <td style="${cellStyle}"><span class="badge badge-hadir">${stats.hadir}</span></td>
                    <td style="${cellStyle}">${stats.izin}</td>
                    <td style="${cellStyle}">${stats.sakit}</td>
                    <td style="${cellStyle}">${stats.alpa}</td>
                </tr>
            `;
        }).join('')
        : `<tr><td colspan="7" style="${cellStyle};padding:18px;color:#64748b">Belum ada guru lembaga yang mendapat tugas menguji.</td></tr>`;

    const report = document.createElement('div');
    report.setAttribute('aria-hidden', 'true');
    report.style.cssText = [
        'position:fixed',
        'left:-10000px',
        'top:0',
        'z-index:-1',
        'box-sizing:border-box',
        'width:1400px',
        'padding:56px 56px 20px',
        'background:#ffffff',
        'color:#1f2937',
        'font-family:Arial,sans-serif',
        'font-size:18px',
        'line-height:1.5'
    ].join(';');
    report.innerHTML = `
        <header style="display:flex;align-items:center;gap:28px;padding-bottom:28px;border-bottom:5px solid #065f46">
            <img src="${new URL('assets/logo.png', document.baseURI).href}"
                alt="" style="width:112px;height:112px;object-fit:contain;flex:0 0 auto">
            <div style="min-width:0">
                <div style="color:#065f46;font-size:30px;font-weight:800;letter-spacing:1.2px">
                    REKAPITULASI KEHADIRAN MUMTAHIN UJIAN
                </div>
                <div style="margin-top:4px;font-size:23px;font-weight:700">${escapeExamHtml(institutionName)}</div>
                <div style="margin-top:16px;color:#374151;font-size:17px">
                    <strong>Periode:</strong> ${escapeExamHtml(period || `${formatTanggalShort(start)} – ${formatTanggalShort(end)}`)}
                    <span style="padding:0 12px;color:#9ca3af">|</span>
                    <strong>Jumlah Hari Ujian:</strong> ${examDayCount} hari
                </div>
            </div>
        </header>
        <section style="margin-top:30px">
            <h2 style="margin:0 0 14px;color:#065f46;font-size:21px">Rekap Kehadiran Mumtahin Guru Lembaga</h2>
            <table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:16px">
                <colgroup>
                    <col style="width:8%"><col style="width:34%"><col style="width:15%">
                    <col style="width:11%"><col style="width:11%"><col style="width:11%"><col style="width:10%">
                </colgroup>
                <thead>
                    <tr>${headers.map(header => `<th style="padding:14px 9px;border:1px solid #065f46;background:#065f46;color:#ffffff;text-align:center;font-size:14px;letter-spacing:.3px">${header}</th>`).join('')}</tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>
        </section>
    `;
    return report;
}

/* ========================
   DATA STORE
======================== */
let lastRekapRows = [];
let lastAbsenByGuru = {};
let lastJadwalDetail = {};
let lastEffectiveByLembaga = {};
let lastEffectiveByGuru = {};
let lastGuruMap = {};
let lastJamTambahanByGuru = {};
let lastExamHistoryRows = [];
let lastExamMumtahinStats = [];
let rekapClassRows = [];
let rekapClassFilterError = '';

/* ========================
   LOAD DATA
======================== */
async function loadLembagaDropdown(session) {
    const { data } = await db.from('lembaga').select('*').order('kode');
    const select = document.getElementById('rekapLembaga');
    select.innerHTML = '<option value="">Semua Lembaga</option>';
    if (data) data.forEach(l => select.innerHTML += `<option value="${l.id}">${l.kode} - ${l.nama}</option>`);
    if (session.lembaga_id) select.value = session.lembaga_id;
}

async function setupRekapClassFilter(session) {
    const options = document.getElementById('rekapClassOptions');
    try {
        await loadRekapClassOptions(session);
    } catch (error) {
        console.error('Gagal memuat daftar kelas rekap:', error);
        rekapClassRows = [];
        rekapClassFilterError = error.message;
        renderRekapClassOptions();
        showToast('Gagal memuat daftar kelas: ' + error.message, 'error');
    }

    document.getElementById('btnPilihSemuaKelas').addEventListener('click', async () => {
        options.querySelectorAll('[data-rekap-class]').forEach(input => { input.checked = true; });
        await reloadRekapForClassFilter(session);
    });
    options.addEventListener('change', async event => {
        if (event.target.matches('[data-rekap-class]')) await reloadRekapForClassFilter(session);
    });
    document.getElementById('rekapLembaga').addEventListener('change', async () => {
        try {
            await loadRekapClassOptions(session);
        } catch (error) {
            console.error('Gagal memuat daftar kelas rekap:', error);
            rekapClassRows = [];
            rekapClassFilterError = error.message;
            renderRekapClassOptions();
            showToast('Gagal memuat daftar kelas: ' + error.message, 'error');
        }
        await reloadRekapForClassFilter(session);
    });
}

async function loadRekapClassOptions(session) {
    const lembagaFilter = document.getElementById('rekapLembaga').value;
    let query = db.from('kelas')
        .select('id, nama, tingkat, lembaga_id, lembaga(kode)')
        .order('lembaga_id')
        .order('tingkat')
        .order('nama');
    if (session.lembaga_id) query = query.eq('lembaga_id', session.lembaga_id);
    else if (lembagaFilter) query = query.eq('lembaga_id', lembagaFilter);

    rekapClassRows = await fetchAllRows(query);
    rekapClassFilterError = '';
    renderRekapClassOptions();
}

function renderRekapClassOptions() {
    const options = document.getElementById('rekapClassOptions');
    if (rekapClassFilterError) {
        options.innerHTML = `<p class="empty-state">Gagal memuat daftar kelas: ${escapeExamHtml(rekapClassFilterError)}</p>`;
        return;
    }
    if (rekapClassRows.length === 0) {
        options.innerHTML = '<p class="empty-state">Belum ada kelas pada lembaga ini.</p>';
        return;
    }

    const showLembaga = !document.getElementById('rekapLembaga').value && !Auth.getSession().lembaga_id;
    options.innerHTML = rekapClassRows.map(item => {
        const tingkat = item.tingkat ? ` (Tingkat ${item.tingkat})` : '';
        const lembaga = Array.isArray(item.lembaga) ? item.lembaga[0] : item.lembaga;
        const prefix = showLembaga && lembaga?.kode ? `${lembaga.kode} · ` : '';
        return `<label class="rekap-class-option">
            <input type="checkbox" data-rekap-class="${escapeExamHtml(item.id)}" checked>
            <span>${escapeExamHtml(prefix + item.nama + tingkat)}</span>
        </label>`;
    }).join('');
}

function getSelectedRekapClassIds() {
    return [...document.querySelectorAll('#rekapClassOptions [data-rekap-class]:checked')]
        .map(input => input.dataset.rekapClass);
}

async function reloadRekapForClassFilter(session) {
    await loadRekap();
    if (Auth.isLembagaAdmin(session) &&
        document.getElementById('rekapUjianStart').value &&
        document.getElementById('rekapUjianEnd').value) {
        await loadExamRecap(session);
    }
}

async function loadRekap() {
    const session = Auth.getSession();
    const startStr = document.getElementById('rekapStart').value;
    const endStr = document.getElementById('rekapEnd').value;

    if (!startStr || !endStr) { showToast('Isi rentang tanggal dulu', 'warning'); return; }
    if (startStr > endStr) { showToast('Tanggal mulai harus sebelum tanggal selesai', 'warning'); return; }

    const tbody = document.getElementById('rekapTable');
    setRekapLoading(true);
    tbody.innerHTML = '<tr><td colspan="10" class="empty-state">Memuat data...</td></tr>';

    try {
        const lembagaFilter = document.getElementById('rekapLembaga').value;
        const selectedClassIds = getSelectedRekapClassIds();
        const selectedClassSet = new Set(selectedClassIds);

        // 1. Data guru
        let guruQuery = db.from('guru').select('id, nama, lembaga_id, lembaga(kode, nama)').order('nama');
        if (session.lembaga_id) guruQuery = guruQuery.eq('lembaga_id', session.lembaga_id);
        else if (lembagaFilter) guruQuery = guruQuery.eq('lembaga_id', lembagaFilter);
        const guruData = await fetchAllRows(guruQuery);
        const guruIds = new Set(guruData.map(g => g.id));

        lastGuruMap = {};
        guruData.forEach(g => {
            const lembaga = Array.isArray(g.lembaga) ? g.lembaga[0] : g.lembaga;
            lastGuruMap[g.id] = {
                nama: g.nama,
                lembaga: lembaga ? lembaga.kode : '-',
                lembagaId: g.lembaga_id,
                lembagaNama: lembaga?.nama || ''
            };
        });

        // 2. Absen — kelas yang tidak dipilih disaring setelah jadwal dimuat
        const selectedGuruIds = [...guruIds];
        const absenData = selectedGuruIds.length
            ? await fetchAllRows(
                db.from('absen').select('guru_id, jadwal_id, status, tanggal, guru_pengganti_id')
                  .gte('tanggal', startStr).lte('tanggal', endStr)
                  .in('guru_id', selectedGuruIds)
            )
            : [];

        // 3. Hari libur — PAGINATED
        let liburQuery = db.from('hari_libur').select('tanggal, lembaga_id')
            .gte('tanggal', startStr).lte('tanggal', endStr);
        const scopeLembagaId = session.lembaga_id || lembagaFilter;
        if (scopeLembagaId) {
            liburQuery = liburQuery.or(`lembaga_id.is.null,lembaga_id.eq.${scopeLembagaId}`);
        }
        const liburData = await fetchAllRows(liburQuery);

        // 3b. Hari ujian — PAGINATED
        let ujianQuery = db.from('hari_ujian').select('tanggal_mulai, tanggal_selesai, lembaga_id')
            .lte('tanggal_mulai', endStr).gte('tanggal_selesai', startStr);
        if (scopeLembagaId) {
            ujianQuery = ujianQuery.or(`lembaga_id.is.null,lembaga_id.eq.${scopeLembagaId}`);
        }
        const ujianData = await fetchAllRows(ujianQuery);

        // 4. Jadwal mingguan
        const jadwalRows = selectedGuruIds.length && selectedClassIds.length
            ? await fetchAllRows(
                db.from('jadwal').select('id, guru_id, hari, rombel(nama, kelas_id), jam_pelajaran(jam_ke, jam_mulai, jam_selesai)')
                  .in('guru_id', selectedGuruIds)
            )
            : [];
        const jadwalData = jadwalRows.filter(jadwal => {
            const rombel = Array.isArray(jadwal.rombel) ? jadwal.rombel[0] : jadwal.rombel;
            return rombel && selectedClassSet.has(rombel.kelas_id);
        });
        const selectedJadwalIds = new Set(jadwalData.map(jadwal => jadwal.id));
        const slotsByGuruDay = {};
        lastJadwalDetail = {};
        const scheduledDaysByLembaga = {};
        const teacherLembagaById = new Map(guruData.map(teacher => [teacher.id, teacher.lembaga_id]));
        jadwalData.forEach(j => {
            const rombel = Array.isArray(j.rombel) ? j.rombel[0] : j.rombel;
            lastJadwalDetail[j.id] = {
                hari: j.hari,
                jamKe: j.jam_pelajaran ? j.jam_pelajaran.jam_ke : null,
                jamMulai: j.jam_pelajaran ? j.jam_pelajaran.jam_mulai : null,
                jamSelesai: j.jam_pelajaran ? j.jam_pelajaran.jam_selesai : null,
                rombel: rombel ? rombel.nama : '-'
            };
            if (guruIds.has(j.guru_id)) {
                if (!slotsByGuruDay[j.guru_id]) slotsByGuruDay[j.guru_id] = {};
                slotsByGuruDay[j.guru_id][j.hari] = (slotsByGuruDay[j.guru_id][j.hari] || 0) + 1;
                const lembagaId = teacherLembagaById.get(j.guru_id);
                if (!scheduledDaysByLembaga[lembagaId]) scheduledDaysByLembaga[lembagaId] = new Set();
                scheduledDaysByLembaga[lembagaId].add(j.hari);
            }
        });

        // 5. Jam tambahan (guru pengganti)
        const jamTambahData = selectedGuruIds.length
            ? await fetchAllRows(
                db.from('jam_tambahan').select('guru_id, tanggal, jam_mulai, jam_selesai, keterangan')
                  .gte('tanggal', startStr).lte('tanggal', endStr)
                  .in('guru_id', selectedGuruIds)
            )
            : [];
        const jamTambahanCount = {};
        lastJamTambahanByGuru = {};
        jamTambahData.forEach(jt => {
            if (guruIds.has(jt.guru_id)) {
                jamTambahanCount[jt.guru_id] = (jamTambahanCount[jt.guru_id] || 0) + 1;
                if (!lastJamTambahanByGuru[jt.guru_id]) lastJamTambahanByGuru[jt.guru_id] = [];
                lastJamTambahanByGuru[jt.guru_id].push(jt);
            }
        });

        // Index absen per guru
        lastAbsenByGuru = {};
        absenData.forEach(a => {
            if (!guruIds.has(a.guru_id) || !selectedJadwalIds.has(a.jadwal_id)) return;
            if (!lastAbsenByGuru[a.guru_id]) lastAbsenByGuru[a.guru_id] = [];
            lastAbsenByGuru[a.guru_id].push(a);
        });

        // 6. Hari efektif per lembaga (bukan Jumat, bukan libur, bukan ujian)
        const lembagaIds = [...new Set(guruData.map(g => g.lembaga_id))];
        lastEffectiveByLembaga = {};
        lastEffectiveByGuru = {};
        const allClassesSelected = selectedClassIds.length > 0 && selectedClassIds.length === rekapClassRows.length;
        for (const lid of lembagaIds) {
            const dates = [];
            let d = new Date(startStr + 'T00:00:00');
            const end = new Date(endStr + 'T00:00:00');
            while (d <= end) {
                const ds = toLocalDateStr(d);
                const isLibur = liburData.some(l =>
                    l.tanggal === ds && (!l.lembaga_id || l.lembaga_id === lid)
                );
                const isUjian = ujianData.some(u =>
                    ds >= u.tanggal_mulai && ds <= u.tanggal_selesai &&
                    (!u.lembaga_id || u.lembaga_id === lid)
                );
                const hasSelectedClassSchedule = allClassesSelected ||
                    (scheduledDaysByLembaga[lid] || new Set()).has(DAY_NAME[d.getDay()]);
                if (d.getDay() !== 5 && !isLibur && !isUjian && hasSelectedClassSchedule) {
                    dates.push({ ds, dayName: DAY_NAME[d.getDay()] });
                }
                d.setDate(d.getDate() + 1);
            }
            lastEffectiveByLembaga[lid] = dates;
        }

        // 7. Rekap per guru — SEMUA STATUS PER JAM
        const rows = guruData.map(g => {
            const institutionDates = lastEffectiveByLembaga[g.lembaga_id] || [];
            const slots = slotsByGuruDay[g.id] || {};
            const effDates = allClassesSelected
                ? institutionDates
                : institutionDates.filter(date => (slots[date.dayName] || 0) > 0);
            lastEffectiveByGuru[g.id] = effDates;
            const hk = effDates.length;
            const hkSet = new Set(effDates.map(e => e.ds));

            // Jam selama hari kerja = slot jadwal guru di setiap hari efektif
            let jamMaks = 0;
            effDates.forEach(e => { jamMaks += slots[e.dayName] || 0; });

            // === SEMUA STATUS DIHITUNG PER JAM (record) ===
            let jamHadir = 0, sakit = 0, izin = 0, alpha = 0;

            (lastAbsenByGuru[g.id] || []).forEach(a => {
                if (!hkSet.has(a.tanggal)) return;
                if (a.status === 'hadir') jamHadir++;
                else if (a.status === 'sakit') sakit++;
                else if (a.status === 'izin') izin++;
                else if (a.status === 'alpha') alpha++;
            });

            const jamTambahan = jamTambahanCount[g.id] || 0;

            // Hari efektif tanpa record absen sama sekali
            const recorded = new Set(
                (lastAbsenByGuru[g.id] || []).map(a => a.tanggal)
            );
            let tanpaKet = 0;
            hkSet.forEach(ds => { if (!recorded.has(ds)) tanpaKet++; });

            const persen = jamMaks > 0 ? (jamHadir / jamMaks) * 100 : 0;

            return {
                id: g.id,
                nama: g.nama,
                lembaga: g.lembaga ? g.lembaga.kode : '-',
                lembagaId: g.lembaga_id,
                hk, jamMaks, jamHadir, jamTambahan, sakit, izin, alpha, tanpaKet, persen
            };
        }).filter(row => row.hk > 0 || row.jamMaks > 0 || row.jamTambahan > 0);

        rows.sort((a, b) => b.persen - a.persen || b.jamHadir - a.jamHadir);
        lastRekapRows = rows;

        // 8. Statistik ringkas
        const totalGuru = rows.length;
        const maxHk = rows.length ? Math.max(...rows.map(r => r.hk)) : 0;
        const totalJamMaks = rows.reduce((s, r) => s + r.jamMaks, 0);
        const totalJamHadir = rows.reduce((s, r) => s + r.jamHadir, 0);
        const totalJamTambahan = rows.reduce((s, r) => s + r.jamTambahan, 0);
        const rata = totalGuru ? rows.reduce((s, r) => s + r.persen, 0) / totalGuru : 0;

        document.getElementById('rsGuru').textContent = totalGuru;
        document.getElementById('rsHariKerja').textContent = maxHk;
        document.getElementById('rsJamMaks').textContent = totalJamMaks;
        document.getElementById('rsJamHadir').textContent = totalJamHadir;
        document.getElementById('rsJamTambahan').textContent = totalJamTambahan;
        document.getElementById('rsRata').textContent = rata.toFixed(2) + '%';

        document.getElementById('rekapRangeChip').textContent =
            `${formatTanggalShort(startStr)} – ${formatTanggalShort(endStr)} · ${totalJamHadir}/${totalJamMaks} jam`;

        // 9. Render tabel
        if (totalGuru === 0) {
            tbody.innerHTML = '<tr><td colspan="10" class="empty-state">Belum ada data guru pada filter ini</td></tr>';
            return;
        }

        tbody.innerHTML = rows.map((r, i) => {
            const rankBadge = i < 3 ? `rank-${i + 1}` : '';
            const noCell = rankBadge ? `<span class="${rankBadge}">${i + 1}</span>` : (i + 1);
            const persenClass = r.persen >= 80 ? 'persen-good' : (r.persen >= 60 ? 'persen-mid' : 'persen-low');

            return `<tr data-guru="${r.id}" title="Klik untuk detail">
                <td>${noCell}</td>
                <td class="cell-strong">${r.nama}</td>
                <td>${r.hk}</td>
                <td class="cell-strong">${r.jamMaks}</td>
                <td><span class="jam-chip">${r.jamHadir}</span></td>
                <td><span class="jam-chip">${r.jamTambahan}</span></td>
                <td>${r.sakit}</td>
                <td>${r.izin}</td>
                <td>${r.alpha}</td>
                <td><span class="${persenClass}">${r.persen.toFixed(2)}%</span></td>
            </tr>`;
        }).join('');

    } catch (error) {
        console.error('Error loadRekap:', error);
        tbody.innerHTML = `<tr><td colspan="10" class="empty-state">Gagal memuat: ${error.message}</td></tr>`;
        showToast('Gagal memuat rekap: ' + error.message, 'error');
    } finally {
        setRekapLoading(false);
    }
}

/* ========================
   MODAL DETAIL PER GURU
======================== */
function showDetailGuru(guruId) {
    const info = lastGuruMap[guruId];
    const row = lastRekapRows.find(r => r.id === guruId);
    if (!info || !row) return;

    const effectiveDates = new Set((lastEffectiveByGuru[guruId] || []).map(date => date.ds));
    const records = (lastAbsenByGuru[guruId] || []).filter(a => effectiveDates.has(a.tanggal)).map(a => {
        const jd = lastJadwalDetail[a.jadwal_id] || {};
        const dayName = jd.hari || DAY_NAME[new Date(a.tanggal + 'T00:00:00').getDay()] || '-';
        return {
            tanggal: a.tanggal,
            status: a.status,
            hari: dayName,
            jamKe: jd.jamKe ?? null,
            waktu: (jd.jamMulai && jd.jamSelesai)
                ? `${jd.jamMulai.substring(0,5)}–${jd.jamSelesai.substring(0,5)}`
                : '',
            rombel: jd.rombel || '-',
            pengganti: a.guru_pengganti_id
                ? (lastGuruMap[a.guru_pengganti_id]?.nama || 'Guru')
                : null
        };
    });

    records.sort((x, y) => x.tanggal.localeCompare(y.tanggal) || (x.jamKe ?? 99) - (y.jamKe ?? 99));

    const recordedDates = new Set(records.map(r => r.tanggal));
    const tanpaKetDates = (lastEffectiveByGuru[guruId] || [])
        .filter(e => !recordedDates.has(e.ds))
        .map(e => ({ ds: e.ds, dayName: e.dayName }));

    let modal = document.getElementById('detailGuruModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'detailGuruModal';
        modal.className = 'modal-overlay';
        document.body.appendChild(modal);
    }

    const statusBadge = (st) => {
        const map = {
            hadir: ['badge-hadir', 'Hadir'],
            sakit: ['badge-sakit', 'Sakit'],
            izin:  ['badge-izin', 'Izin'],
            alpha: ['badge-alpha', 'Alpha']
        };
        const [cls, label] = map[st] || ['badge-izin', st];
        return `<span class="badge ${cls}">${label}</span>`;
    };

    const initials = (nama) => {
        const p = nama.trim().split(/\s+/);
        return ((p[0]?.[0] || '') + (p[1]?.[0] || '')).toUpperCase();
    };
    const jamTambahanList = (lastJamTambahanByGuru[guruId] || []).sort((a, b) =>
        a.tanggal.localeCompare(b.tanggal) || (a.jam_mulai || '').localeCompare(b.jam_mulai || '')
    );

    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <div class="dg-head">
                    <span class="gp-avatar">${initials(info.nama)}</span>
                    <div>
                        <h3>${info.nama}</h3>
                        <small class="dg-sub">${info.lembaga} · ${formatTanggalShort(document.getElementById('rekapStart').value)} – ${formatTanggalShort(document.getElementById('rekapEnd').value)}</small>
                    </div>
                </div>
                <button class="modal-close" id="dgClose">&times;</button>
            </div>
            <div class="modal-body">
                <div class="dg-summary">
                    <div class="dg-sum-item"><strong>${row.jamHadir}</strong><span>Hadir (jam)</span></div>
                    <div class="dg-sum-item"><strong>${row.jamTambahan}</strong><span>Tambahan (jam)</span></div>
                    <div class="dg-sum-item"><strong>${row.sakit}</strong><span>Sakit (jam)</span></div>
                    <div class="dg-sum-item"><strong>${row.izin}</strong><span>Izin (jam)</span></div>
                    <div class="dg-sum-item"><strong>${row.alpha}</strong><span>Alpha (jam)</span></div>
                </div>

                <div class="dg-filters" id="dgFilters">
                    <button class="dg-chip active" data-day="all">Semua Hari</button>
                </div>

                <div class="dg-records" id="dgRecords"></div>

                ${jamTambahanList.length > 0 ? `
                    <div class="dg-tanpa">
                        <h5><i data-lucide="clock"></i> Rincian Jam Tambahan (${jamTambahanList.length})</h5>
                        <div class="dg-tanpa-dates">
                            ${jamTambahanList.map(jt => {
                                const mulai = jt.jam_mulai ? jt.jam_mulai.substring(0, 5) : '-';
                                const selesai = jt.jam_selesai ? jt.jam_selesai.substring(0, 5) : '-';
                                return `<span>${formatTanggalShort(jt.tanggal)} · ${mulai}–${selesai}</span>`;
                            }).join('')}
                        </div>
                    </div>` : ''}

                ${tanpaKetDates.length > 0 ? `
                    <div class="dg-tanpa">
                        <h5><i data-lucide="calendar-x"></i> Hari Efektif Tanpa Keterangan (${tanpaKetDates.length})</h5>
                        <div class="dg-tanpa-dates">
                            ${tanpaKetDates.map(t => `<span>${t.dayName}, ${formatTanggalShort(t.ds)}</span>`).join('')}
                        </div>
                    </div>` : ''}
            </div>
        </div>
    `;
    modal.classList.add('show');
    lucide.createIcons();

    const close = () => modal.classList.remove('show');
    modal.querySelector('#dgClose').onclick = close;
    modal.onclick = (e) => { if (e.target === modal) close(); };

    const filterWrap = modal.querySelector('#dgFilters');
    const uniqueDays = [...new Set(records.map(r => r.hari))];
    uniqueDays.forEach(day => {
        const chip = document.createElement('button');
        chip.className = 'dg-chip';
        chip.dataset.day = day;
        chip.textContent = day;
        filterWrap.appendChild(chip);
    });

    const recordsEl = modal.querySelector('#dgRecords');

    function renderList(filterDay) {
        const shown = filterDay === 'all' ? records : records.filter(r => r.hari === filterDay);

        if (shown.length === 0) {
            recordsEl.innerHTML = '<div class="empty-state">Tidak ada catatan absensi pada filter ini</div>';
            return;
        }

        recordsEl.innerHTML = shown.map(r => `
            <div class="dg-row">
                <div class="dg-date">
                    <strong>${r.hari}</strong>
                    <small>${formatTanggalShort(r.tanggal)}</small>
                </div>
                <div class="dg-jam">
                    ${r.jamKe ? `Jam ${r.jamKe}` : 'Jam -'}${r.waktu ? ` · ${r.waktu}` : ''}
                    <small>${r.rombel !== '-' ? ` · ${r.rombel}` : ''}${r.pengganti ? ` · <em>Digantikan: ${r.pengganti}</em>` : ''}</small>
                </div>
                ${statusBadge(r.status)}
            </div>
        `).join('');
    }

    renderList('all');

    filterWrap.addEventListener('click', function(e) {
        const chip = e.target.closest('.dg-chip');
        if (!chip) return;
        filterWrap.querySelectorAll('.dg-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        renderList(chip.dataset.day);
    });
}

/* ========================
   EXPORT 1: CSV (Excel)
======================== */
function exportCsv() {
    if (!lastRekapRows.length) { showToast('Belum ada data untuk diunduh', 'warning'); return; }

    const header = ['No', 'Nama Guru', 'Lembaga', 'Hari Kerja', 'Jam Selama HK', 'Hadir (Jam)', 'Jam Tambahan', 'Sakit (Jam)', 'Izin (Jam)', 'Alpha (Jam)', 'Persentase'];
    const lines = lastRekapRows.map((r, i) =>
        [i + 1, `"${r.nama}"`, r.lembaga, r.hk, r.jamMaks, r.jamHadir, r.jamTambahan, r.sakit, r.izin, r.alpha, r.persen.toFixed(2) + '%'].join(';')
    );

    const startStr = document.getElementById('rekapStart').value;
    const endStr = document.getElementById('rekapEnd').value;
    const csv = '\uFEFF' + [header.join(';'), ...lines].join('\r\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rekap-absen-${startStr}_sd_${endStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);

    showToast('CSV berhasil diunduh', 'success');
}

/* ========================
   EXPORT 2: SALIN TEKS (WhatsApp)
======================== */
function buildWaText() {
    const startStr = document.getElementById('rekapStart').value;
    const endStr = document.getElementById('rekapEnd').value;
    const lembagaSelect = document.getElementById('rekapLembaga');
    const lembagaName = lembagaSelect.value
        ? lembagaSelect.options[lembagaSelect.selectedIndex].text
        : 'Semua Lembaga';

    const lines = [];
    lines.push('*REKAP KEHADIRAN GURU*');
    lines.push(`Periode: ${formatTanggalShort(startStr)} s.d. ${formatTanggalShort(endStr)}`);
    lines.push(`Lembaga: ${lembagaName}`);
    lines.push('');
    lastRekapRows.forEach((r, i) => {
        const persen = r.persen.toFixed(2).replace('.', ',');
        lines.push(`${i + 1}. *${r.nama}*`);
        lines.push(`   Hadir: ${r.jamHadir}/${r.jamMaks} jam (${persen}%)`);
        if (r.jamTambahan > 0) lines.push(`   Jam tambahan: ${r.jamTambahan} jam`);
        const detail = [];
        if (r.sakit > 0) detail.push(`Sakit ${r.sakit} jam`);
        if (r.izin > 0) detail.push(`Izin ${r.izin} jam`);
        if (r.alpha > 0) detail.push(`Alpha ${r.alpha} jam`);
        if (detail.length > 0) lines.push(`   ${detail.join(' · ')}`);
    });
    return lines.join('\n');
}

async function salinTeks() {
    if (!lastRekapRows.length) { showToast('Belum ada data untuk disalin', 'warning'); return; }

    const text = buildWaText();
    try {
        await navigator.clipboard.writeText(text);
        showToast('Teks disalin! Tempel di WhatsApp', 'success');
    } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast('Teks disalin! Tempel di WhatsApp', 'success');
    }
}

/* ========================
   EXPORT 3: COPY GAMBAR
======================== */
function getRekapImageInstitutionName() {
    const select = document.getElementById('rekapLembaga');
    const session = Auth.getSession();
    const selectedId = select.value || session?.lembaga_id;
    if (selectedId) {
        const name = Object.values(lastGuruMap).find(teacher => teacher.lembagaId === selectedId)?.lembagaNama;
        if (name) return name;
        const label = select.options[select.selectedIndex]?.textContent || '';
        return label.includes(' - ') ? label.slice(label.indexOf(' - ') + 3) : label;
    }

    const names = [...new Set(Object.values(lastGuruMap)
        .map(teacher => teacher.lembagaNama)
        .filter(Boolean))];
    return names.length ? names.join(' · ') : 'Semua Lembaga';
}

function getRekapImageClassNames() {
    const selectedIds = new Set(getSelectedRekapClassIds());
    const showLembaga = !document.getElementById('rekapLembaga').value && !Auth.getSession()?.lembaga_id;
    return rekapClassRows
        .filter(item => selectedIds.has(item.id))
        .map(item => {
            const lembaga = Array.isArray(item.lembaga) ? item.lembaga[0] : item.lembaga;
            const prefix = showLembaga && lembaga?.kode ? `${lembaga.kode} · ` : '';
            const tingkat = item.tingkat ? ` (Tingkat ${item.tingkat})` : '';
            return `${prefix}${item.nama}${tingkat}`;
        });
}

function createRekapImageTemplate() {
    const start = document.getElementById('rekapStart').value;
    const end = document.getElementById('rekapEnd').value;
    const institutionName = getRekapImageInstitutionName();
    const classNames = getRekapImageClassNames();
    const headers = ['No', 'Nama Guru', 'HK', 'Jam', 'Hadir', 'Tambahan', 'Sakit', 'Izin', 'Alpa', 'Persentase'];
    const cellStyle = 'padding:12px 9px;border:1px solid #d1d5db;text-align:center;vertical-align:middle';
    const rowsHtml = lastRekapRows.map((row, index) => {
        const rankClass = index < 3 ? `rank-${index + 1}` : '';
        const rank = rankClass
            ? `<span class="${rankClass}">${index + 1}</span>`
            : String(index + 1);
        const percentageClass = row.persen >= 80 ? 'persen-good' : (row.persen >= 60 ? 'persen-mid' : 'persen-low');
        return `
            <tr style="background:${index % 2 ? '#f3f7f5' : '#ffffff'}">
                <td style="${cellStyle}">${rank}</td>
                <td style="${cellStyle};text-align:left;font-weight:600">${escapeExamHtml(row.nama)}</td>
                <td style="${cellStyle}">${row.hk}</td>
                <td style="${cellStyle}">${row.jamMaks}</td>
                <td style="${cellStyle}"><span class="jam-chip">${row.jamHadir}</span></td>
                <td style="${cellStyle}">${row.jamTambahan}</td>
                <td style="${cellStyle}">${row.sakit}</td>
                <td style="${cellStyle}">${row.izin}</td>
                <td style="${cellStyle}">${row.alpha}</td>
                <td style="${cellStyle}"><span class="${percentageClass}">${row.persen.toFixed(2)}%</span></td>
            </tr>
        `;
    }).join('');

    const report = document.createElement('div');
    report.setAttribute('aria-hidden', 'true');
    report.style.cssText = [
        'position:fixed',
        'left:-10000px',
        'top:0',
        'z-index:-1',
        'box-sizing:border-box',
        'width:1500px',
        'padding:56px 56px 20px',
        'background:#ffffff',
        'color:#1f2937',
        'font-family:Arial,sans-serif',
        'font-size:18px',
        'line-height:1.5'
    ].join(';');
    report.innerHTML = `
        <header style="display:flex;align-items:center;gap:28px;padding-bottom:28px;border-bottom:5px solid #065f46">
            <img src="${new URL('assets/logo.png', document.baseURI).href}"
                alt="" style="width:112px;height:112px;object-fit:contain;flex:0 0 auto">
            <div style="min-width:0">
                <div style="color:#065f46;font-size:30px;font-weight:800;letter-spacing:1.2px">
                    REKAPITULASI KEHADIRAN GURU
                </div>
                <div style="margin-top:4px;font-size:23px;font-weight:700">${escapeExamHtml(institutionName)}</div>
                <div style="margin-top:16px;color:#374151;font-size:17px">
                    <strong>Periode:</strong> ${escapeExamHtml(formatTanggalShort(start))} – ${escapeExamHtml(formatTanggalShort(end))}
                    <span style="padding:0 12px;color:#9ca3af">|</span>
                    <strong>Hari Kerja (HK) efektif:</strong> ${escapeExamHtml(document.getElementById('rsHariKerja').textContent)}
                </div>
                <div style="margin-top:5px;color:#374151;font-size:16px">
                    <strong>Kelas yang direkap:</strong>
                    ${escapeExamHtml(classNames.length ? classNames.join(', ') : 'Tidak ada kelas dipilih')}
                </div>
            </div>
        </header>
        <table style="width:100%;margin-top:30px;border-collapse:collapse;table-layout:fixed;font-size:16px">
            <colgroup>
                <col style="width:5%"><col style="width:25%"><col style="width:7%"><col style="width:8%">
                <col style="width:8%"><col style="width:10%"><col style="width:8%"><col style="width:8%">
                <col style="width:8%"><col style="width:13%">
            </colgroup>
            <thead>
                <tr>${headers.map(header => `<th style="padding:14px 9px;border:1px solid #065f46;background:#065f46;color:#ffffff;text-align:center;font-size:14px;letter-spacing:.3px">${header}</th>`).join('')}</tr>
            </thead>
            <tbody>
                ${rowsHtml}
            </tbody>
        </table>
    `;
    return report;
}

async function copyGambar() {
    if (!lastRekapRows.length) { showToast('Belum ada data untuk disalin', 'warning'); return; }

    const btn = document.getElementById('btnCopyGambar');
    btn.disabled = true;
    btn.innerHTML = '<i data-lucide="loader-2" class="spin-icon"></i> Menyiapkan...';
    lucide.createIcons();

    let report;
    try {
        report = createRekapImageTemplate();
        document.body.appendChild(report);
        const logo = report.querySelector('img');
        await logo.decode();
        if (document.fonts?.ready) await document.fonts.ready;
        const canvas = await html2canvas(report, {
            backgroundColor: '#ffffff',
            scale: 2,
            useCORS: true,
            logging: false,
            windowWidth: report.scrollWidth,
            windowHeight: report.scrollHeight,
            scrollX: 0,
            scrollY: 0
        });

        const blob = await new Promise((resolve, reject) => canvas.toBlob(
            result => result ? resolve(result) : reject(new Error('Gagal membuat gambar PNG')),
            'image/png'
        ));

        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            showToast('Gambar disalin! Tempel di WhatsApp/Chat', 'success');
        } catch (e) {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'rekap-absen.png';
            a.click();
            URL.revokeObjectURL(url);
            showToast('Browser tidak mendukung salin gambar — diunduh sebagai PNG', 'info');
        }
    } catch (e) {
        showToast('Gagal membuat gambar: ' + e.message, 'error');
    } finally {
        if (report) report.remove();
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="image"></i> Copy Gambar';
        lucide.createIcons();
    }
}