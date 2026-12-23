begin;
set local lock_timeout = '5s';

-- "Create Invoice" fixes the two dates printed on the invoice of an order.
create table if not exists public.job_invoices (
  job_id text primary key references public.jobs(id) on delete cascade,
  invoice_date date not null,
  due_date date not null,
  created_by text references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One link opens one invoice. Card data never reaches this database: the card
-- form belongs to Stripe. Money is recorded through stripe_payment_attempts.
create table if not exists public.invoice_payment_links (
  id uuid primary key,
  job_id text not null references public.jobs(id) on delete cascade,
  token text not null unique,
  invoice_number text not null,
  -- null means "the whole remaining balance"; a number is a requested deposit.
  requested_cents integer,
  created_by text references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  emailed_at timestamptz,
  first_viewed_at timestamptz,
  paid_at timestamptz,
  revoked_at timestamptz,
  constraint invoice_payment_links_token_format check (token ~ '^[A-Za-z0-9_-]{22,64}$'),
  constraint invoice_payment_links_amount_valid check (requested_cents is null or requested_cents >= 50)
);

create unique index if not exists invoice_payment_links_one_open_idx
  on public.invoice_payment_links (job_id)
  where revoked_at is null and paid_at is null;

create index if not exists invoice_payment_links_job_idx
  on public.invoice_payment_links (job_id, created_at desc);

-- What the client saw, agreed to and signed, saved before the card is charged.
create table if not exists public.invoice_payment_signatures (
  id uuid primary key,
  link_id uuid not null references public.invoice_payment_links(id) on delete cascade,
  job_id text not null references public.jobs(id) on delete cascade,
  attempt_id uuid not null references public.stripe_payment_attempts(id) on delete restrict,
  signer_name text not null,
  strokes jsonb not null,
  amount_cents integer not null,
  agreement text not null,
  invoice_snapshot jsonb not null,
  ip_address text,
  user_agent text,
  signed_at timestamptz not null default now(),
  constraint invoice_payment_signatures_name_length check (char_length(signer_name) between 2 and 120),
  constraint invoice_payment_signatures_amount_positive check (amount_cents > 0)
);

create index if not exists invoice_payment_signatures_attempt_idx
  on public.invoice_payment_signatures (attempt_id, signed_at desc);
create index if not exists invoice_payment_signatures_link_idx
  on public.invoice_payment_signatures (link_id, signed_at desc);

create index if not exists stripe_payment_attempts_online_link_idx
  on public.stripe_payment_attempts ((metadata->>'link_id'))
  where metadata->>'channel' = 'online_invoice';

commit;
