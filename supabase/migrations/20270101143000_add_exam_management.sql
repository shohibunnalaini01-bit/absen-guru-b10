create table public.ruang_ujian (
    id uuid primary key default gen_random_uuid(),
    lembaga_id uuid not null references public.lembaga(id) on delete cascade,
    nama_ruang text not null check (length(trim(nama_ruang)) > 0),
    created_at timestamptz not null default now(),
    constraint ruang_ujian_lembaga_nama_key unique (lembaga_id, nama_ruang),
    constraint ruang_ujian_id_lembaga_key unique (id, lembaga_id)
);

create table public.jadwal_ujian (
    id uuid primary key default gen_random_uuid(),
    lembaga_id uuid not null references public.lembaga(id) on delete cascade,
    tanggal date not null,
    kelas_id uuid not null references public.kelas(id) on delete restrict,
    mata_pelajaran text not null check (length(trim(mata_pelajaran)) > 0),
    jenis_ujian text not null check (jenis_ujian in ('tulis', 'praktek')),
    mode_tempat text not null check (mode_tempat in ('ruang', 'kelas')),
    ruang_id uuid,
    rombel_id uuid references public.rombel(id) on delete set null,
    jam_ke integer not null check (jam_ke > 0),
    created_at timestamptz not null default now(),
    constraint jadwal_ujian_id_lembaga_key unique (id, lembaga_id),
    constraint jadwal_ujian_ruang_lembaga_fkey
        foreign key (ruang_id, lembaga_id)
        references public.ruang_ujian(id, lembaga_id)
        on delete restrict,
    constraint jadwal_ujian_mode_location_check check (
        (jenis_ujian = 'praktek' and mode_tempat = 'kelas' and ruang_id is null)
        or
        (jenis_ujian = 'tulis' and mode_tempat = 'ruang' and ruang_id is not null and rombel_id is null)
        or
        (jenis_ujian = 'tulis' and mode_tempat = 'kelas' and ruang_id is null)
    )
);

create table public.absen_ujian (
    id uuid primary key default gen_random_uuid(),
    jadwal_ujian_id uuid not null unique,
    lembaga_id uuid not null references public.lembaga(id) on delete cascade,
    tanggal date not null,
    mumtahin1_tipe text not null check (mumtahin1_tipe in ('guru', 'silang')),
    mumtahin1_guru_id uuid references public.guru(id) on delete restrict,
    mumtahin1_nama_silang text,
    mumtahin1_status text check (mumtahin1_status in ('hadir', 'izin', 'sakit', 'alpa')),
    mumtahin2_tipe text not null default 'kosong' check (mumtahin2_tipe in ('guru', 'silang', 'kosong')),
    mumtahin2_guru_id uuid references public.guru(id) on delete restrict,
    mumtahin2_nama_silang text,
    mumtahin2_status text check (mumtahin2_status in ('hadir', 'izin', 'sakit', 'alpa')),
    catatan text,
    created_at timestamptz not null default now(),
    constraint absen_ujian_jadwal_lembaga_fkey
        foreign key (jadwal_ujian_id, lembaga_id)
        references public.jadwal_ujian(id, lembaga_id)
        on delete cascade,
    constraint absen_ujian_mumtahin1_check check (
        (mumtahin1_tipe = 'guru'
            and mumtahin1_guru_id is not null
            and nullif(trim(mumtahin1_nama_silang), '') is null
            and mumtahin1_status is not null)
        or
        (mumtahin1_tipe = 'silang'
            and mumtahin1_guru_id is null
            and nullif(trim(mumtahin1_nama_silang), '') is not null
            and mumtahin1_status is null)
    ),
    constraint absen_ujian_mumtahin2_check check (
        (mumtahin2_tipe = 'kosong'
            and mumtahin2_guru_id is null
            and nullif(trim(mumtahin2_nama_silang), '') is null
            and mumtahin2_status is null)
        or
        (mumtahin2_tipe = 'guru'
            and mumtahin2_guru_id is not null
            and nullif(trim(mumtahin2_nama_silang), '') is null
            and mumtahin2_status is not null)
        or
        (mumtahin2_tipe = 'silang'
            and mumtahin2_guru_id is null
            and nullif(trim(mumtahin2_nama_silang), '') is not null
            and mumtahin2_status is null)
    )
);

create index jadwal_ujian_lembaga_tanggal_idx
    on public.jadwal_ujian (lembaga_id, tanggal, jam_ke);
create index jadwal_ujian_kelas_idx on public.jadwal_ujian (kelas_id, tanggal);
create index absen_ujian_lembaga_idx on public.absen_ujian (lembaga_id);

-- Match the existing client-side session model; this does not enforce tenant isolation on the server.
grant select, insert, update, delete on public.ruang_ujian, public.jadwal_ujian, public.absen_ujian
    to anon, authenticated;
