-- Owner invite links (24h) and per-user grants for backups and adjustments.

alter table public.profiles
  add column if not exists username text,
  add column if not exists must_change_credentials boolean not null default false,
  add column if not exists credentials_deadline timestamptz,
  add column if not exists can_download_backups boolean not null default false,
  add column if not exists can_adjust boolean not null default false,
  add column if not exists adjustment_authorized_by uuid references public.profiles (id) on delete set null;

create unique index if not exists profiles_org_username_lower
  on public.profiles (organization_id, lower(username))
  where username is not null and organization_id is not null;

create table if not exists public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  outlet_id uuid references public.outlets (id) on delete set null,
  user_id uuid references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'cashier')),
  full_name text not null,
  channel text not null check (channel in ('whatsapp', 'email')),
  contact text not null,
  token text not null unique,
  temp_username text not null,
  expires_at timestamptz not null,
  activated_at timestamptz,
  collapsed_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists staff_invites_user_id_idx
  on public.staff_invites (user_id);

alter table public.staff_invites enable row level security;

comment on table public.staff_invites is
  'Owner-issued login links. Service role only. Expires in 24 hours unless the user sets a username and password.';
