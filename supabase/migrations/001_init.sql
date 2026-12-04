-- Quick Share schema
-- Run via Supabase SQL editor or: supabase db push

create extension if not exists "pgcrypto";

-- Active share statuses
create type public.share_status as enum ('active', 'expired', 'deleted');

create table public.shares (
  id uuid primary key default gen_random_uuid(),
  access_code char(6) not null,
  text_content text,
  delete_token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  status public.share_status not null default 'active',
  constraint shares_access_code_format check (access_code ~ '^[0-9]{6}$'),
  constraint shares_text_length check (text_content is null or char_length(text_content) <= 2000000)
);

-- Only one active share may own a given code
create unique index shares_active_access_code_uidx
  on public.shares (access_code)
  where status = 'active';

create index shares_expires_at_idx on public.shares (expires_at)
  where status = 'active';

create index shares_delete_token_idx on public.shares (delete_token);

create table public.shared_files (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.shares (id) on delete cascade,
  original_filename text not null,
  storage_path text not null unique,
  file_size bigint not null check (file_size > 0 and file_size <= 1073741824),
  mime_type text not null,
  uploaded boolean not null default false,
  created_at timestamptz not null default now(),
  constraint shared_files_filename_len check (char_length(original_filename) between 1 and 255),
  constraint shared_files_path_safe check (storage_path !~ '\.\.')
);

create index shared_files_share_id_idx on public.shared_files (share_id);

-- Simple IP-based rate limiting used by edge functions
create table public.rate_limits (
  id bigserial primary key,
  action text not null,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index rate_limits_lookup_idx
  on public.rate_limits (action, ip_hash, created_at desc);

-- Auto-expire active shares past expires_at
create or replace function public.expire_due_shares()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  affected integer;
begin
  update public.shares
  set status = 'expired'
  where status = 'active'
    and expires_at <= now();
  get diagnostics affected = row_count;
  return affected;
end;
$$;

-- Lock down tables: no direct anon/authenticated access.
-- All reads/writes go through Edge Functions using the service role.
alter table public.shares enable row level security;
alter table public.shared_files enable row level security;
alter table public.rate_limits enable row level security;

revoke all on public.shares from anon, authenticated;
revoke all on public.shared_files from anon, authenticated;
revoke all on public.rate_limits from anon, authenticated;

-- Private storage bucket for shared files
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'shared-files',
  'shared-files',
  false,
  1073741824,
  null
)
on conflict (id) do update
set public = false,
    file_size_limit = 1073741824;

-- No public storage policies — only service role / signed URLs
drop policy if exists "Deny public select shared-files" on storage.objects;
drop policy if exists "Deny public insert shared-files" on storage.objects;
drop policy if exists "Deny public update shared-files" on storage.objects;
drop policy if exists "Deny public delete shared-files" on storage.objects;
