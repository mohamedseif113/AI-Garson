-- Stage 2: iyzico card payments table
create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  table_no int not null,
  order_ids text[] not null,
  amount numeric not null,
  currency text not null default 'TRY',
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'expired')),
  iyzico_token text unique,
  conversation_id text unique,
  payment_page_url text,
  failure_reason text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

alter table payments enable row level security;

alter table orders
  add column if not exists payment_channel text;
