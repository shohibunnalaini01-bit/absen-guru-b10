// js/absen.js
// Halaman Absensi — FINAL v3
// Tambahan: hari ujian → KBM tidak berjalan (seperti hari libur)

document.addEventListener('DOMContentLoaded', async function() {
    await HijriCalendar.ready;

    const session = Auth.getSession();
    if (!session) { window.location.href = 'login.html'; return; }

    if (session.role === 'pembaca_rekap') {
        showToast('Anda tidak memiliki akses', 'error');
        setTimeout(() => window.location.href = 'rekap.html', 1500);
        return;
    }

    initUI(session);
    startClock();
    const today = toLocalDateStr(new Date());
    const requestedDate = new URLSearchParams(window.location.search).get('tanggal');
    const hasRequestedDate = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate || '') &&
        toLocalDateStr(new Date(`${requestedDate}T00:00:00`)) === requestedDate;
    document.getElementById('tanggalAbsen').value = hasRequestedDate ? requestedDate : today;

    document.getElementById('btnLoadAbsen').addEventListener('click', loadAbsensi);
    const examDateQuickField = document.getElementById('examDateQuickField');
    const examDateQuickSelect = document.getElementById('tanggalUjianCepat');
    if (Auth.isLembagaAdmin(session) && examDateQuickField && examDateQuickSelect) {
        examDateQuickField.hidden = false;
        examDateQuickSelect.addEventListener('change', async () => {
            if (!examDateQuickSelect.value) return;
            document.getElementById('tanggalAbsen').value = examDateQuickSelect.value;
            await loadAbsensi();
        });
    }
    document.getElementById('btnHariIni').addEventListener('click', async function() {
        document.getElementById('tanggalAbsen').value = toLocalDateStr(new Date());
        if (examDateQuickSelect) examDateQuickSelect.value = '';
        await loadAbsensi();
    });
    document.getElementById('btnSimpanAbsen').addEventListener('click', simpanSemuaAbsen);
    document.getElementById('btnHapusAbsen').addEventListener('click', hapusAbsenHariIni);

    try {
        await loadLembagaDropdown(session);
        await loadExamDateOptions(session);
        await checkAbsenStatus();
        if (hasRequestedDate || Auth.isLembagaAdmin(session)) await loadAbsensi();
    } finally {
        AppLoading.hide();
    }
});

/* ========================
   HELPERS
======================== */
function toLocalDateStr(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ========================
   LOADING STATE
======================== */
let isLoadingAbsen = false;

function setAbsenLoading(isLoading) {
    const btnLoad = document.getElementById('btnLoadAbsen');
    const btnToday = document.getElementById('btnHariIni');
    const container = document.getElementById('kelasContainer');

    if (!btnLoad.dataset.origHtml) btnLoad.dataset.origHtml = btnLoad.innerHTML;
    if (!btnToday.dataset.origHtml) btnToday.dataset.origHtml = btnToday.innerHTML;

    if (isLoading) {
        isLoadingAbsen = true;
        btnLoad.disabled = true;
        btnToday.disabled = true;
        btnLoad.innerHTML = '<i data-lucide="loader-2" class="spin-icon"></i> Memuat...';
        container.innerHTML = `
            <div class="absen-loading">
                <i data-lucide="loader-2" class="spin-icon-big"></i>
                <p>Memuat data absensi...</p>
            </div>`;
    } else {
        isLoadingAbsen = false;
        btnLoad.disabled = false;
        btnToday.disabled = false;
        btnLoad.innerHTML = btnLoad.dataset.origHtml;
        btnToday.innerHTML = btnToday.dataset.origHtml;
    }
    lucide.createIcons();
}

/* ========================
   INIT UI
======================== */
function initUI(session) {
    const today = new Date();
    const hariNama = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const bulanNama = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

    const masehiStr = `${hariNama[today.getDay()]}, ${today.getDate()} ${bulanNama[today.getMonth()]} ${today.getFullYear()}`;
    const hijriStr = HijriCalendar.format(today);

    document.getElementById('hijriSidebar').textContent = hijriStr;
    document.getElementById('gregorianSidebar').textContent = masehiStr;
    document.getElementById('todayDisplay').textContent = `${hijriStr} | ${masehiStr}`;
    document.getElementById('userName').textContent = session.nama;
    document.getElementById('userRole').textContent = session.role.replace(/_/g, ' ').toUpperCase();

    const sidebarNav = document.getElementById('sidebarNav');
    if (session.role.startsWith('pengabsen_')) {
        sidebarNav.innerHTML = `
            <a href="absen.html" class="nav-item active"><i data-lucide="clipboard-check"></i><span>Absensi</span></a>
        `;
    } else {
        sidebarNav.innerHTML = `
            <a href="index.html" class="nav-item"><i data-lucide="layout-dashboard"></i><span>Dashboard</span></a>
            <a href="jadwal.html" class="nav-item"><i data-lucide="calendar-days"></i><span>Jadwal & Data</span></a>
            <a href="absen.html" class="nav-item active"><i data-lucide="clipboard-check"></i><span>Absensi</span></a>
            <a href="rekap.html" class="nav-item"><i data-lucide="bar-chart-3"></i><span>Rekap Laporan</span></a>
            ${session.role === 'superadmin' ? '<a href="manajemen-user.html" class="nav-item"><i data-lucide="settings"></i><span>Khusus Admin</span></a>' : ''}
        `;
    }

    if (session.role === 'superadmin') {
        const wrapper = document.querySelector('.lembaga-select-wrapper');
        if (wrapper) wrapper.style.display = 'block';
    } else if (session.lembaga_id) {
        document.getElementById('absenLembaga').value = session.lembaga_id;
    }

    const menuToggle = document.getElementById('menuToggle');
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    if (menuToggle && sidebar && overlay) {
        menuToggle.addEventListener('click', () => { sidebar.classList.toggle('open'); overlay.classList.toggle('show'); });
        overlay.addEventListener('click', () => { sidebar.classList.remove('open'); overlay.classList.remove('show'); });
    }

    document.getElementById('btnLogout').addEventListener('click', function() {
        showToast('Mengeluarkan akun...', 'warning', 1500);
        setTimeout(() => { Auth.logout(); }, 1000);
    });
    lucide.createIcons();
}

function startClock() {
    const clockEl = document.getElementById('realTimeClock');
    function updateClock() {
        const now = new Date();
        clockEl.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')} WIB`;
    }
    updateClock();
    setInterval(updateClock, 1000);
}

async function loadLembagaDropdown(session) {
    const { data } = await db.from('lembaga').select('*').order('kode');
    if (data) {
        const select = document.getElementById('absenLembaga');
        select.innerHTML = '<option value="">-- Pilih Lembaga --</option>';
        data.forEach(l => select.innerHTML += `<option value="${l.id}">${l.kode} - ${l.nama}</option>`);
        if (session.lembaga_id) select.value = session.lembaga_id;

        select.addEventListener('change', async () => {
            await loadExamDateOptions(session);
            const tanggal = document.getElementById('tanggalAbsen').value;
            if (tanggal) await loadAbsensi();
        });
    }
}

async function loadExamDateOptions(session) {
    const field = document.getElementById('examDateQuickField');
    const select = document.getElementById('tanggalUjianCepat');
    if (!field || !select || !Auth.isLembagaAdmin(session)) return;

    const lembagaId = session.lembaga_id;
    const currentDate = document.getElementById('tanggalAbsen').value;
    try {
        const { data, error } = await db.from('hari_ujian')
            .select('tanggal_mulai, tanggal_selesai, keterangan, lembaga_id')
            .or(`lembaga_id.is.null,lembaga_id.eq.${lembagaId}`)
            .order('tanggal_mulai');
        if (error) throw error;

        const dates = new Map();
        (data || []).forEach(range => {
            let date = new Date(`${range.tanggal_mulai}T00:00:00`);
            const end = new Date(`${range.tanggal_selesai}T00:00:00`);
            while (date <= end) {
                const dateString = toLocalDateStr(date);
                if (!dates.has(dateString)) dates.set(dateString, range.keterangan || 'Hari Ujian');
                date.setDate(date.getDate() + 1);
            }
        });

        select.innerHTML = '<option value="">Pilih tanggal ujian</option>' +
            [...dates.entries()].map(([dateString, description]) => {
                const date = new Date(`${dateString}T00:00:00`);
                const masehi = date.toLocaleDateString('id-ID', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric'
                });
                const hijri = HijriCalendar.format(date);
                return `<option value="${dateString}">${escapeExamText(masehi)} · ${escapeExamText(hijri)} H — ${escapeExamText(description)}</option>`;
            }).join('');
        select.value = dates.has(currentDate) ? currentDate : '';
    } catch (error) {
        console.error('Gagal memuat daftar tanggal ujian:', error);
        select.innerHTML = '<option value="">Tanggal ujian gagal dimuat</option>';
        showToast('Gagal memuat tanggal hari ujian: ' + error.message, 'error');
    }
}

/* ========================
   LOAD ABSENSI
======================== */
async function loadAbsensi() {
    if (isLoadingAbsen) return;

    const tanggal = document.getElementById('tanggalAbsen').value;
    const session = Auth.getSession();
    const lembagaId = session.role === 'superadmin'
        ? document.getElementById('absenLembaga').value || session.lembaga_id
        : session.lembaga_id;

    if (!tanggal) { showToast('Pilih tanggal terlebih dahulu', 'warning'); return; }
    if (!lembagaId) { showToast('Pilih Lembaga terlebih dahulu', 'warning'); return; }

    setAbsenLoading(true);

    try {
        const examContainer = document.getElementById('ujianAbsensiContainer');
        const regularContainer = document.getElementById('kelasContainerWrapper');
        examContainer.hidden = true;
        regularContainer.hidden = false;

        const hijriDate = HijriCalendar.format(new Date(tanggal + 'T00:00:00'));
        document.getElementById('hijriDisplay').textContent = hijriDate;

        const dayIndex = new Date(tanggal + 'T00:00:00').getDay();

        const hariUjianResult = await db.from('hari_ujian')
            .select('keterangan, lembaga_id')
            .lte('tanggal_mulai', tanggal)
            .gte('tanggal_selesai', tanggal)
            .or(`lembaga_id.is.null,lembaga_id.eq.${lembagaId}`);
        if (hariUjianResult.error) throw hariUjianResult.error;

        const ujianBerlaku = (hariUjianResult.data || []).find(u =>
            !u.lembaga_id || u.lembaga_id === lembagaId
        );
        if (ujianBerlaku) {
            if (Auth.isLembagaAdmin(session) && session.lembaga_id === lembagaId) {
                await loadExamAttendance(tanggal, lembagaId);
            } else {
                showNoKbmMessage('Hari Ujian — Tidak Ada KBM', ujianBerlaku.keterangan || '');
            }
            return;
        }

        // Hari Jumat tetap libur untuk KBM reguler.
        if (dayIndex === 5) {
            showNoKbmMessage('Hari Jumat - Libur');
            return;
        }

        const hariMap = {6: 'Sabtu', 0: 'Ahad', 1: 'Senin', 2: 'Selasa', 3: 'Rabu', 4: 'Kamis'};
        const dayName = hariMap[dayIndex];

        const { data: rombelData } = await db.from('rombel').select('*, kelas(nama)').eq('lembaga_id', lembagaId).order('nama');
        const { data: guruData } = await db.from('guru').select('*').eq('lembaga_id', lembagaId).order('nama');

        if (!rombelData || rombelData.length === 0) {
            document.getElementById('kelasContainer').innerHTML = '<div class="empty-state" style="padding: 40px 0;">Tidak ada data rombel untuk lembaga ini</div>';
            document.getElementById('btnActionWrapper').style.display = 'none';
            return;
        }

        const rombelIds = rombelData.map(r => r.id);

        const { data: allJadwal } = await db.from('jadwal')
            .select('*, guru(nama), jam_pelajaran(jam_ke, jam_mulai, jam_selesai)')
            .in('rombel_id', rombelIds)
            .eq('hari', dayName);

        const { data: allAbsen } = await db.from('absen').select('*')
            .eq('tanggal', tanggal)
            .in('rombel_id', rombelIds);

        const jadwalByRombel = {};
        (allJadwal || []).forEach(j => {
            if (!jadwalByRombel[j.rombel_id]) jadwalByRombel[j.rombel_id] = [];
            jadwalByRombel[j.rombel_id].push(j);
        });
        Object.values(jadwalByRombel).forEach(arr =>
            arr.sort((a, b) => (a.jam_pelajaran?.jam_ke ?? 0) - (b.jam_pelajaran?.jam_ke ?? 0))
        );

        const absenByRombel = {};
        (allAbsen || []).forEach(a => {
            if (!absenByRombel[a.rombel_id]) absenByRombel[a.rombel_id] = [];
            absenByRombel[a.rombel_id].push(a);
        });

        /* ===== STATUS PER ROMBEL (banner) ===== */
        let rombelTotal = 0, rombelSudah = 0, slotTotal = 0, slotTerisi = 0;

        rombelData.forEach(rombel => {
            const jadwalData = jadwalByRombel[rombel.id] || [];
            if (jadwalData.length === 0) return;
            rombelTotal++;
            slotTotal += jadwalData.length;

            const existingAbsen = absenByRombel[rombel.id] || [];
            const slotsRecorded = Math.min(existingAbsen.length, jadwalData.length);
            slotTerisi += slotsRecorded;
            if (slotsRecorded === jadwalData.length) {
                rombelSudah++;
            }
        });

        const tglObj = new Date(tanggal + 'T00:00:00');
        const tglID = tglObj.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

        let bannerClass = 'asb-none', bannerIcon = 'circle-dashed', bannerText = 'Belum ada rombel yang diabsen';
        if (rombelTotal > 0 && rombelSudah === rombelTotal) {
            bannerClass = 'asb-done'; bannerIcon = 'check-check';
            bannerText = 'Semua rombel sudah diabsen';
        } else if (slotTerisi > 0) {
            bannerClass = 'asb-partial'; bannerIcon = 'circle-dotted';
            bannerText = 'Absensi sebagian — ada rombel yang belum diisi';
        }

        const bannerHtml = `
            <div class="absen-status-banner ${bannerClass}">
                <i data-lucide="${bannerIcon}"></i>
                <div class="asb-info">
                    <strong>Absensi ${tglID}</strong>
                    <span>${bannerText} — ${rombelSudah}/${rombelTotal} rombel · ${slotTerisi}/${slotTotal} slot tercatat</span>
                    <div class="asb-track"><div class="asb-fill" style="width: ${slotTotal > 0 ? Math.round(slotTerisi / slotTotal * 100) : 0}%"></div></div>
                </div>
            </div>
        `;

        /* ===== RENDER KARTU ROMBEL ===== */
        let finalHtml = bannerHtml;

        for (const rombel of rombelData) {
            const jadwalData = jadwalByRombel[rombel.id] || [];
            const existingAbsen = absenByRombel[rombel.id] || [];

            const slotsRecorded = Math.min(existingAbsen.length, jadwalData.length);
            const sudah = jadwalData.length > 0 && slotsRecorded === jadwalData.length;
            const sebagian = slotsRecorded > 0 && !sudah;
            const badge = jadwalData.length > 0
                ? (sudah
                    ? `<span class="rombel-badge rb-done"><i data-lucide="check"></i> Lengkap · ${slotsRecorded}/${jadwalData.length} slot</span>`
                    : sebagian
                        ? `<span class="rombel-badge rb-partial"><i data-lucide="circle-dotted"></i> Sebagian · ${slotsRecorded}/${jadwalData.length} slot</span>`
                        : `<span class="rombel-badge rb-belum"><i data-lucide="circle"></i> Belum diisi</span>`)
                : '';

            if (jadwalData.length === 0) {
                finalHtml += `
                <div class="kelas-card" style="margin-bottom: 25px;">
                    <div class="kelas-header"><i data-lucide="school"></i> Rombel ${rombel.nama}</div>
                    <div class="empty-state">Tidak ada jadwal untuk rombel ini hari itu</div>
                </div>`;
                continue;
            }

            finalHtml += `
            <div class="kelas-card" style="margin-bottom: 25px;" data-rombel-id="${rombel.id}">
                <div class="kelas-header">
                    <i data-lucide="school"></i> Rombel ${rombel.nama}
                    ${badge}
                </div>
                <table class="kelas-table">
                    <thead>
                        <tr>
                            <th style="width:100px;">Jam</th>
                            <th>Guru</th>
                            <th style="width:200px;">Status (H/S/I/A)</th>
                            <th style="width:180px;">Guru Pengganti</th>
                        </tr>
                    </thead>
                    <tbody>
            `;

            for (const jadwal of jadwalData) {
                const jp = jadwal.jam_pelajaran || {};
                const existing = existingAbsen.find(a => a.jadwal_id === jadwal.id);
                const currentStatus = existing ? existing.status : 'hadir';
                const currentPengganti = existing ? (existing.guru_pengganti_id || '') : '';

                let penggantiOptions = '<option value="">-- Kosong --</option>';
                (guruData || []).forEach(g => {
                    if (g.id !== jadwal.guru_id) {
                        penggantiOptions += `<option value="${g.id}" ${currentPengganti === g.id ? 'selected' : ''}>${g.nama}</option>`;
                    }
                });

                const isPenggantiDisabled = currentStatus === 'hadir' ? 'disabled' : '';

                finalHtml += `
                    <tr data-guru-id="${jadwal.guru_id}" data-rombel-id="${rombel.id}" data-jadwal-id="${jadwal.id}"
                        data-jam-mulai="${jp.jam_mulai || ''}" data-jam-selesai="${jp.jam_selesai || ''}">
                        <td data-label="Jam"><div class="kelas-cell-value kelas-time-row"><strong class="kelas-jam-ke">Jam ${jp.jam_ke ?? '-'}</strong><span class="kelas-jam-range">${(jp.jam_mulai || '').substring(0,5)} - ${(jp.jam_selesai || '').substring(0,5)}</span></div></td>
                        <td data-label="Guru"><div class="kelas-cell-value kelas-teacher-name">${jadwal.guru ? jadwal.guru.nama : '-'}</div></td>
                        <td class="status-col" data-label="Status">
                            <div class="kelas-cell-value">
                                <div class="status-radio">
                                    <label class="status-hadir"><input type="radio" name="status_${rombel.id}_${jadwal.id}" value="hadir" ${currentStatus === 'hadir' ? 'checked' : ''} onchange="togglePengganti(this)"><span>H</span></label>
                                    <label class="status-sakit"><input type="radio" name="status_${rombel.id}_${jadwal.id}" value="sakit" ${currentStatus === 'sakit' ? 'checked' : ''} onchange="togglePengganti(this)"><span>S</span></label>
                                    <label class="status-izin"><input type="radio" name="status_${rombel.id}_${jadwal.id}" value="izin" ${currentStatus === 'izin' ? 'checked' : ''} onchange="togglePengganti(this)"><span>I</span></label>
                                    <label class="status-alpha"><input type="radio" name="status_${rombel.id}_${jadwal.id}" value="alpha" ${currentStatus === 'alpha' ? 'checked' : ''} onchange="togglePengganti(this)"><span>A</span></label>
                                </div>
                            </div>
                        </td>
                        <td data-label="Guru Pengganti">
                            <div class="kelas-cell-value">
                                <select class="pengganti-select" ${isPenggantiDisabled}>
                                    ${penggantiOptions}
                                </select>
                            </div>
                        </td>
                    </tr>
                `;
            }
            finalHtml += `</tbody></table></div>`;
        }

        document.getElementById('kelasContainer').innerHTML = finalHtml;
        document.getElementById('btnActionWrapper').style.display = finalHtml !== '' ? 'flex' : 'none';

    } catch (error) {
        console.error('Error loadAbsensi:', error);
        document.getElementById('kelasContainer').innerHTML = `<div class="empty-state" style="padding: 40px 0;">Gagal memuat: ${error.message}</div>`;
        document.getElementById('btnActionWrapper').style.display = 'none';
    } finally {
        setAbsenLoading(false);
    }
}

function showNoKbmMessage(title, detail = '') {
    const container = document.getElementById('kelasContainer');
    container.innerHTML = `<div class="empty-state" style="padding: 40px 0;"><strong style="color: var(--accent-dark);">${escapeExamText(title)}</strong>${detail ? `<br><small>${escapeExamText(detail)}</small>` : ''}</div>`;
    document.getElementById('kelasContainerWrapper').hidden = false;
    document.getElementById('ujianAbsensiContainer').hidden = true;
    document.getElementById('btnActionWrapper').style.display = 'none';
}

function escapeExamText(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
}

async function loadExamAttendance(tanggal, lembagaId) {
    const container = document.getElementById('ujianAbsensiContainer');
    const [roomsResult, classesResult, attendanceResult, teachersResult] = await Promise.all([
        db.from('ruang_ujian')
            .select('id, nama_ruang, kelas_ids')
            .eq('lembaga_id', lembagaId)
            .order('nama_ruang'),
        db.from('kelas')
            .select('id, nama, tingkat')
            .eq('lembaga_id', lembagaId)
            .order('tingkat')
            .order('nama'),
        db.from('absen_ujian')
            .select('ruang_id, lembaga_id, tanggal, mumtahin1_tipe, mumtahin1_guru_id, mumtahin1_nama_silang, mumtahin1_status, mumtahin2_tipe, mumtahin2_guru_id, mumtahin2_nama_silang, mumtahin2_status')
            .eq('lembaga_id', lembagaId)
            .eq('tanggal', tanggal),
        db.from('guru')
            .select('id, nama')
            .eq('lembaga_id', lembagaId)
            .order('nama')
    ]);
    const failed = [roomsResult, classesResult, attendanceResult, teachersResult].find(result => result.error);
    if (failed) throw failed.error;

    const rooms = roomsResult.data || [];
    const classesById = new Map((classesResult.data || []).map(item => [item.id, item]));
    const attendanceByRoom = new Map((attendanceResult.data || []).map(record => [record.ruang_id, record]));
    const teachers = teachersResult.data || [];
    const teacherOptions = {
        teachersById: new Map(teachers.map(teacher => [teacher.id, teacher])),
        html: teachers.map(teacher =>
        `<option value="${teacher.id}">${escapeExamText(teacher.nama)}</option>`
        ).join('')
    };
    const date = new Date(`${tanggal}T00:00:00`);
    const hijriDate = HijriCalendar.format(date);
    const masehiDate = date.toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });
    if (rooms.length === 0) {
        container.innerHTML = `
            <div class="exam-attendance-heading">
                <div><h2>Absensi &amp; Penugasan Mumtahin Ujian</h2><p>${escapeExamText(hijriDate)} · ${escapeExamText(masehiDate)}</p></div>
            </div>
            <div class="empty-state">Belum ada ruang ujian untuk lembaga ini.</div>`;
        document.getElementById('kelasContainerWrapper').hidden = true;
        container.hidden = false;
        return;
    }

    container.innerHTML = `
        <div class="exam-attendance-heading">
            <div><h2>Absensi &amp; Penugasan Mumtahin Ujian</h2><p>${escapeExamText(hijriDate)} · ${escapeExamText(masehiDate)}</p></div>
        </div>
        ${rooms.map(room => {
            const roomClassNames = (Array.isArray(room.kelas_ids) ? room.kelas_ids : [])
                .map(id => classesById.get(id))
                .filter(Boolean)
                .map(item => `${item.nama}${item.tingkat ? ` (Tingkat ${item.tingkat})` : ''}`);
            const roomLabel = roomClassNames.join(', ') || 'Belum ada kelas yang ditetapkan';
            const record = attendanceByRoom.get(room.id);
            return `
                <article class="card exam-room-card" data-exam-room-id="${escapeExamText(room.id)}" data-exam-date="${tanggal}">
                    <header class="exam-room-heading">
                        <h3>${escapeExamText(room.nama_ruang)}</h3>
                        <p class="exam-room-class-label">Kelas: ${escapeExamText(roomLabel)}</p>
                    </header>
                    <div class="exam-mumtahin-grid">
                        ${renderExamMumtahinSlot(1, record, teacherOptions)}
                        ${renderExamMumtahinSlot(2, record, teacherOptions)}
                    </div>
                    <div class="exam-card-actions">
                        <span class="exam-save-state">${record ? 'Penugasan tersimpan' : 'Belum ada penugasan tersimpan'}</span>
                        <button type="button" class="btn btn-primary" data-save-exam-assignment><i data-lucide="save"></i> Simpan Mumtahin</button>
                    </div>
                </article>
            `;
        }).join('')}
    `;

    document.getElementById('kelasContainerWrapper').hidden = true;
    container.hidden = false;
    container.onchange = event => {
        const typeSelect = event.target.closest('[data-exam-slot-type]');
        if (typeSelect) updateExamMumtahinSlot(typeSelect.closest('[data-exam-slot]'));
    };
    container.onclick = async event => {
        const button = event.target.closest('[data-save-exam-assignment]');
        if (button) await saveExamAssignment(button.closest('[data-exam-room-id]'), lembagaId, teachers);
    };
    container.querySelectorAll('.exam-room-card').forEach(card => {
        [1, 2].forEach(slot => {
            const record = attendanceByRoom.get(card.dataset.examRoomId);
            const typeSelect = card.querySelector(`[data-exam-slot-type="${slot}"]`);
            if (typeSelect && record) typeSelect.value = record[`mumtahin${slot}_tipe`] || (slot === 2 ? 'kosong' : 'guru');
            const teacherSelect = card.querySelector(`[data-exam-slot-guru="${slot}"]`);
            if (teacherSelect && record) teacherSelect.value = record[`mumtahin${slot}_guru_id`] || '';
            const statusSelect = card.querySelector(`[data-exam-slot-status="${slot}"]`);
            if (statusSelect && record) statusSelect.value = record[`mumtahin${slot}_status`] || '';
            const nameInput = card.querySelector(`[data-exam-slot-cross="${slot}"]`);
            if (nameInput && record) nameInput.value = record[`mumtahin${slot}_nama_silang`] || '';
            updateExamMumtahinSlot(card.querySelector(`[data-exam-slot="${slot}"]`));
        });
    });
    lucide.createIcons();
}

function renderExamMumtahinSlot(slot, record, teacherOptions) {
    const type = record?.[`mumtahin${slot}_tipe`] || (slot === 2 ? 'kosong' : 'guru');
    const status = record?.[`mumtahin${slot}_status`] || 'hadir';
    const guruId = record?.[`mumtahin${slot}_guru_id`] || '';
    const silangName = record?.[`mumtahin${slot}_nama_silang`] || '';
    const guruName = teacherOptions.teachersById.get(guruId)?.nama || 'Guru tidak ditemukan';
    const statusOptions = ['hadir', 'izin', 'sakit', 'alpa'].map(value =>
        `<option value="${value}"${status === value ? ' selected' : ''}>${value.charAt(0).toUpperCase() + value.slice(1)}</option>`
    ).join('');

    if (type === 'guru' && guruId) {
        return `
            <section class="exam-mumtahin-slot" data-exam-slot="${slot}">
                <h4>Mumtahin ${slot}</h4>
                <input type="hidden" data-exam-slot-type="${slot}" value="guru">
                <div class="exam-guru-fields">
                    <div class="exam-assigned-person">
                        <strong>Guru Lembaga</strong>
                        <span>${escapeExamText(guruName)}</span>
                        <input type="hidden" data-exam-slot-guru="${slot}" value="${escapeExamText(guruId)}">
                    </div>
                    <label>Status Kehadiran
                        <select data-exam-slot-status="${slot}">${statusOptions}</select>
                    </label>
                </div>
                <div class="exam-cross-fields" hidden></div>
            </section>`;
    }

    if (type === 'silang' && silangName) {
        return `
            <section class="exam-mumtahin-slot" data-exam-slot="${slot}">
                <h4>Mumtahin ${slot}</h4>
                <input type="hidden" data-exam-slot-type="${slot}" value="silang">
                <div class="exam-guru-fields" hidden></div>
                <div class="exam-cross-fields">
                    <input type="hidden" data-exam-slot-cross="${slot}" value="${escapeExamText(silangName)}">
                    <span class="exam-cross-badge">${escapeExamText(silangName)} · Penguji Luar / Tidak Masuk Absen Guru Internal</span>
                </div>
            </section>`;
    }

    return `
        <section class="exam-mumtahin-slot" data-exam-slot="${slot}">
            <h4>Mumtahin ${slot}</h4>
            <label>Tipe Penguji
                <select data-exam-slot-type="${slot}">
                    ${slot === 2 ? `<option value="kosong" ${type === 'kosong' ? 'selected' : ''}>Tidak Ada / Kosong</option>` : ''}
                    <option value="guru" ${type === 'guru' ? 'selected' : ''}>Guru Lembaga</option>
                    <option value="silang" ${type === 'silang' ? 'selected' : ''}>Mumtahin Silang (Luar Lembaga)</option>
                </select>
            </label>
            <div class="exam-guru-fields">
                <label>Guru
                    <select data-exam-slot-guru="${slot}">
                        <option value="">Pilih guru</option>${teacherOptions.html}
                    </select>
                </label>
                <label>Status Kehadiran
                    <select data-exam-slot-status="${slot}">
                        <option value="">Pilih status</option>
                        ${statusOptions}
                    </select>
                </label>
            </div>
            <div class="exam-cross-fields">
                <label>Nama Mumtahin Silang
                    <input type="text" data-exam-slot-cross="${slot}" maxlength="150" placeholder="Nama penguji luar">
                </label>
                <span class="exam-cross-badge">Penguji Luar / Tidak Masuk Absen Guru Internal</span>
            </div>
        </section>
    `;
}

function updateExamMumtahinSlot(slotElement) {
    if (!slotElement) return;
    const type = slotElement.querySelector('[data-exam-slot-type]').value;
    slotElement.querySelector('.exam-guru-fields').hidden = type !== 'guru';
    slotElement.querySelector('.exam-cross-fields').hidden = type !== 'silang';
}

async function saveExamAssignment(card, lembagaId, teachers) {
    const session = Auth.getSession();
    if (!card || !Auth.isLembagaAdmin(session) || session.lembaga_id !== lembagaId) {
        showToast('Tidak memiliki akses untuk menyimpan penugasan ujian', 'error');
        return;
    }

    const assignment = {
        ruang_id: card.dataset.examRoomId,
        lembaga_id: session.lembaga_id,
        tanggal: card.dataset.examDate
    };

    for (const slot of [1, 2]) {
        const slotElement = card.querySelector(`[data-exam-slot="${slot}"]`);
        const type = slotElement.querySelector('[data-exam-slot-type]').value;
        assignment[`mumtahin${slot}_tipe`] = type;
        assignment[`mumtahin${slot}_guru_id`] = null;
        assignment[`mumtahin${slot}_nama_silang`] = null;
        assignment[`mumtahin${slot}_status`] = null;

        if (slot === 2 && type === 'kosong') continue;
        if (type === 'guru') {
            const guruId = slotElement.querySelector(`[data-exam-slot-guru="${slot}"]`).value;
            const status = slotElement.querySelector(`[data-exam-slot-status="${slot}"]`).value;
            if (!guruId || !teachers.some(teacher => teacher.id === guruId) ||
                !['hadir', 'izin', 'sakit', 'alpa'].includes(status)) {
                showToast(`Pilih guru dan status Mumtahin ${slot}`, 'warning');
                return;
            }
            assignment[`mumtahin${slot}_guru_id`] = guruId;
            assignment[`mumtahin${slot}_status`] = status;
        } else if (type === 'silang') {
            const name = slotElement.querySelector(`[data-exam-slot-cross="${slot}"]`).value.trim();
            if (!name) {
                showToast(`Isi nama Mumtahin Silang ${slot}`, 'warning');
                return;
            }
            assignment[`mumtahin${slot}_nama_silang`] = name;
        } else {
            showToast(`Tipe Mumtahin ${slot} tidak valid`, 'warning');
            return;
        }
    }

    const button = card.querySelector('[data-save-exam-assignment]');
    button.disabled = true;
    try {
        const { error } = await db.from('absen_ujian').upsert(assignment, { onConflict: 'tanggal,ruang_id' });
        if (error) throw error;
        card.querySelector('.exam-save-state').textContent = 'Penugasan tersimpan';
        showToast('Penugasan mumtahin berhasil disimpan', 'success');
    } catch (error) {
        console.error('Gagal menyimpan penugasan ujian:', error);
        showToast('Gagal menyimpan penugasan: ' + error.message, 'error');
    } finally {
        button.disabled = false;
    }
}

function togglePengganti(radioBtn) {
    const row = radioBtn.closest('tr');
    const selectPengganti = row.querySelector('.pengganti-select');
    selectPengganti.disabled = radioBtn.value === 'hadir';
    if (radioBtn.value === 'hadir') selectPengganti.value = "";
}

/* ========================
   SIMPAN SEMUA ABSEN
======================== */
async function simpanSemuaAbsen() {
    const tanggal = document.getElementById('tanggalAbsen').value;
    const btnSimpan = document.getElementById('btnSimpanAbsen');

    if (!tanggal) { showToast('Tanggal tidak valid', 'error'); return; }
    if (btnSimpan && btnSimpan.disabled) return;

    const rows = document.querySelectorAll('.kelas-table tbody tr');

    if (rows.length === 0) {
        showToast('Tidak ada data absensi untuk disimpan', 'warning');
        return;
    }

    if (btnSimpan) {
        btnSimpan.disabled = true;
        btnSimpan.innerHTML = '<i data-lucide="loader-2" class="spin-icon"></i> Menyimpan...';
        lucide.createIcons();
    }

    let insertData = [];
    let jamTambahanData = [];
    let rombelIds = new Set();
    const seenJadwal = new Set();
    const seenJamTambah = new Set();

    rows.forEach(row => {
        const jadwalId = row.dataset.jadwalId;
        const rombelId = row.dataset.rombelId;
        const guruId = row.dataset.guruId;
        const jamMulai = row.dataset.jamMulai;
        const jamSelesai = row.dataset.jamSelesai;

        if (!jadwalId) return;
        if (seenJadwal.has(jadwalId)) return;
        seenJadwal.add(jadwalId);

        rombelIds.add(rombelId);

        const radioName = `status_${rombelId}_${jadwalId}`;
        const selectedRadio = row.querySelector(`input[name="${radioName}"]:checked`);
        const status = selectedRadio ? selectedRadio.value : 'hadir';

        const penggantiSelect = row.querySelector('.pengganti-select');
        const penggantiId = penggantiSelect ? penggantiSelect.value : null;

        insertData.push({
            jadwal_id: jadwalId,
            guru_id: guruId,
            rombel_id: rombelId,
            tanggal: tanggal,
            status: status,
            guru_pengganti_id: penggantiId || null
        });

        if (status !== 'hadir' && penggantiId) {
            const jtKey = `${penggantiId}|${jamMulai}|${jamSelesai}`;
            if (!seenJamTambah.has(jtKey)) {
                seenJamTambah.add(jtKey);
                jamTambahanData.push({
                    guru_id: penggantiId,
                    tanggal: tanggal,
                    jam_mulai: jamMulai,
                    jam_selesai: jamSelesai,
                    keterangan: `Menggantikan guru`
                });
            }
        }
    });

    try {
        const rombelIdsArray = Array.from(rombelIds);

        if (rombelIdsArray.length > 0) {
            await db.from('absen').delete().eq('tanggal', tanggal).in('rombel_id', rombelIdsArray);
        }

        if (insertData.length > 0) {
            const { error: absenError } = await db.from('absen').insert(insertData);
            if (absenError) throw absenError;
        }

        if (jamTambahanData.length > 0) {
            const guruIds = jamTambahanData.map(jt => jt.guru_id);
            await db.from('jam_tambahan').delete().eq('tanggal', tanggal).in('guru_id', guruIds);

            const { error: jtError } = await db.from('jam_tambahan').insert(jamTambahanData);
            if (jtError) throw jtError;
        }

        showToast('Absensi berhasil disimpan!', 'success');
        loadAbsensi();

    } catch (error) {
        showToast('Gagal menyimpan: ' + error.message, 'error');
    }

    if (btnSimpan) {
        btnSimpan.disabled = false;
        btnSimpan.innerHTML = '<i data-lucide="save"></i> Simpan Absensi';
        lucide.createIcons();
    }
}

async function hapusAbsenHariIni() {
    const tanggal = document.getElementById('tanggalAbsen').value;
    const session = Auth.getSession();
    const lembagaId = session.role === 'superadmin'
        ? document.getElementById('absenLembaga').value || session.lembaga_id
        : session.lembaga_id;

    if (!tanggal || !lembagaId) return;

    showToast('Menghapus absen...', 'warning', 1500);
    try {
        const { data: rombelData } = await db.from('rombel').select('id').eq('lembaga_id', lembagaId);
        const rombelIds = rombelData.map(r => r.id);

        if (rombelIds.length > 0) {
            await db.from('absen').delete().eq('tanggal', tanggal).in('rombel_id', rombelIds);
        }

        showToast('Absensi berhasil dihapus', 'success');
        loadAbsensi();
    } catch (error) {
        showToast('Gagal menghapus: ' + error.message, 'error');
    }
}

/* ========================
   HADIR SEMUA + AUTO-SAVE
======================== */
(function setupHadirSemua() {

    function injectButton() {
        const wrapper = document.getElementById('btnActionWrapper');
        if (wrapper && !document.getElementById('btnHadirSemua')) {
            const btn = document.createElement('button');
            btn.id = 'btnHadirSemua';
            btn.className = 'btn btn-success';
            btn.type = 'button';
            btn.innerHTML = '<i data-lucide="check-check"></i> Hadir Semua';
            wrapper.prepend(btn);
            lucide.createIcons();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectButton);
    } else {
        injectButton();
    }

    const wrapperEl = document.getElementById('btnActionWrapper');
    if (wrapperEl) {
        const observer = new MutationObserver(() => {
            if (wrapperEl.style.display !== 'none' && !document.getElementById('btnHadirSemua')) {
                injectButton();
            }
        });
        observer.observe(wrapperEl, { childList: true, subtree: true, attributes: true });
    }

    let isHadirSemuaRunning = false;

    document.addEventListener('click', async function(e) {
        const btn = e.target.closest('#btnHadirSemua');
        if (!btn) return;
        e.preventDefault();

        if (isHadirSemuaRunning) return;
        if (isLoadingAbsen) return;

        const btnSimpan = document.getElementById('btnSimpanAbsen');
        if (btnSimpan && btnSimpan.disabled) return;

        isHadirSemuaRunning = true;
        btn.disabled = true;
        btn.innerHTML = '<i data-lucide="loader-2" class="spin-icon"></i> Menyimpan...';
        lucide.createIcons();

        const rows = document.querySelectorAll('.kelas-table tbody tr');
        rows.forEach(row => {
            const jadwalId = row.dataset.jadwalId;
            const rombelId = row.dataset.rombelId;
            if (!jadwalId || !rombelId) return;

            const radio = row.querySelector(`input[name="status_${rombelId}_${jadwalId}"][value="hadir"]`);
            if (radio) {
                radio.checked = true;
                togglePengganti(radio);
            }
        });

        try {
            await simpanSemuaAbsen();
        } catch (err) {
            showToast('Gagal menyimpan: ' + err.message, 'error');
        }

        const existing = document.getElementById('btnHadirSemua');
        if (existing) {
            existing.disabled = false;
            existing.innerHTML = '<i data-lucide="check-check"></i> Hadir Semua';
            lucide.createIcons();
        }
        isHadirSemuaRunning = false;
    });

})();

/* ========================
   GLOBAL LOCK ABSENSI
======================== */
async function checkAbsenStatus() {
    const session = Auth.getSession();
    const { data, error } = await db.from('pengaturan').select('value').eq('key', 'absen_status').single();

    const isGlobalLocked = data && data.value === 'closed';

    const lockCard = document.getElementById('absenLockCard');
    const warningBox = document.getElementById('absenLockedWarning');
    const kelasWrapper = document.getElementById('kelasContainerWrapper');
    const btnActionWrapper = document.getElementById('btnActionWrapper');

    if (session.role === 'superadmin' && lockCard) {
        lockCard.style.display = 'block';

        const lockLabel = document.getElementById('absenLockLabel');
        const lockDesc = document.getElementById('absenLockDesc');
        const btnToggle = document.getElementById('btnToggleAbsen');

        if (isGlobalLocked) {
            lockLabel.textContent = 'TERKUNCI';
            lockLabel.style.color = 'var(--danger)';
            lockDesc.textContent = 'Absensi dikunci. Pengabsen tidak dapat mengisi/mengubah data.';
            btnToggle.innerHTML = '<i data-lucide="unlock"></i> Buka Absensi';
            btnToggle.className = 'btn btn-success';
        } else {
            lockLabel.textContent = 'BUKA';
            lockLabel.style.color = 'var(--success)';
            lockDesc.textContent = 'Absensi dibuka untuk diisi.';
            btnToggle.innerHTML = '<i data-lucide="lock"></i> Kunci Absensi';
            btnToggle.className = 'btn btn-danger';
        }
        lucide.createIcons();
    } else if (lockCard) {
        lockCard.style.display = 'none';
    }

    if (isGlobalLocked && session.role !== 'superadmin') {
        warningBox.style.display = 'block';
        kelasWrapper.style.opacity = '0.4';
        kelasWrapper.style.pointerEvents = 'none';
        if (btnActionWrapper) btnActionWrapper.style.display = 'none';
    } else {
        warningBox.style.display = 'none';
        kelasWrapper.style.opacity = '1';
        kelasWrapper.style.pointerEvents = 'auto';
    }
}

async function toggleAbsenStatus() {
    const { data, error } = await db.from('pengaturan').select('value').eq('key', 'absen_status').single();
    const currentStatus = data ? data.value : 'open';
    const newStatus = currentStatus === 'open' ? 'closed' : 'open';

    const { error: updateError } = await db.from('pengaturan').update({ value: newStatus }).eq('key', 'absen_status');

    if (updateError) {
        showToast('Gagal mengubah status: ' + updateError.message, 'error');
    } else {
        showToast(`Absensi berhasil ${newStatus === 'open' ? 'DIBUKA' : 'DIKUNCI'}!`, 'success');
        checkAbsenStatus();
    }
}