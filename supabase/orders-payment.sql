-- Stage 1: Bill request & payment method tracking on orders
alter table orders
  add column if not exists payment_method text,
  add column if not exists payment_status text not null default 'unpaid',
  add column if not exists bill_requested_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'orders_payment_method_check'
  ) then
    alter table orders
      add constraint orders_payment_method_check
      check (payment_method is null or payment_method in ('cash', 'card'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'orders_payment_status_check'
  ) then
    alter table orders
      add constraint orders_payment_status_check
      check (payment_status in ('unpaid', 'cash_pending', 'card_pending', 'paid'));
  end if;
end $$;

alter table orders enable row level security;
