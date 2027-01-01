alter table public.ruang_ujian
    add column if not exists kelas_ids uuid[] not null default '{}'::uuid[];

alter table public.absen_ujian
    add column if not exists ruang_id uuid;

do $$
begin
    if exists (
        select 1
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'absen_ujian'
          and column_name = 'jadwal_ujian_id'
          and is_nullable = 'NO'
    ) then
        execute 'alter table public.absen_ujian alter column jadwal_ujian_id drop not null';
    end if;

    if not exists (
        select 1
        from pg_constraint
        where conname = 'absen_ujian_ruang_id_fkey'
          and conrelid = 'public.absen_ujian'::regclass
    ) then
        alter table public.absen_ujian
            add constraint absen_ujian_ruang_id_fkey
            foreign key (ruang_id)
            references public.ruang_ujian(id)
            on delete cascade;
    end if;
end $$;

create unique index if not exists absen_ujian_tanggal_ruang_key
    on public.absen_ujian (tanggal, ruang_id);
