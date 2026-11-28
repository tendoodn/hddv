-- Existing phone values stay intact; new teacher records need only a name and CCCD.
alter table public.tp_mysign_teachers alter column phone drop not null;
