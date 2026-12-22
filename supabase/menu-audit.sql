-- Run in Supabase SQL Editor for the /admin audit log & storage bucket

create table if not exists menu_audit (
  id bigserial primary key,
  summary text not null,
  created_at timestamptz not null default now()
);

-- Ensure columns exist on menu_items (safe if already present)
alter table menu_items add column if not exists available boolean not null default true;
alter table menu_items add column if not exists todays_special boolean not null default false;
alter table menu_items add column if not exists updated_at timestamptz not null default now();

-- Ensure public storage bucket "menu" exists for image uploads
insert into storage.buckets (id, name, public)
values ('menu', 'menu', true)
on conflict (id) do update set public = true;
