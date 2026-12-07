begin;

-- Manual job costing is not payment evidence. Only an explicitly confirmed
-- purchase with a vendor, document reference and paid date enters the ledger.
-- Existing unmarked rows and inventory consumption remain non-cash.
create or replace function nestwise_integration.source_projection(p_kind text, p_row jsonb)
returns jsonb language sql immutable set search_path = pg_catalog, pg_temp as $$
 select case p_kind when 'stripe_attempt' then jsonb_build_object(
  'id',p_row->>'id','status',p_row->>'internal_status','stripe_status',p_row->>'stripe_status',
  'intent_id',p_row->>'stripe_payment_intent_id','charge_id',p_row->>'charge_id',
  'balance_transaction_id',p_row->>'balance_transaction_id','currency',p_row->>'currency',
  'charge_cents',p_row->>'charge_amount_cents','fee_cents',p_row->>'actual_fee_cents',
  'net_cents',p_row->>'actual_net_cents','recorded_at',p_row->>'completed_at')
 when 'parts_receipt' then
  case when p_row->>'content_hash' like 'manual:%' and not (
    coalesce(length(btrim(p_row->'data'->>'nestwisePaidReference')),0) between 1 and 100
    and coalesce(length(btrim(p_row->'data'->>'supplier')),0) between 1 and 200
    and coalesce(p_row->'data'->>'date','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    and p_row->>'inventory_usage_id' is null
  ) then '{}'::jsonb
  else
   jsonb_build_object(
    'id',p_row->>'id','status',p_row->>'status','deleted_at',p_row->>'deleted_at',
    -- Internal fingerprint of the manual record, NOT an attachment checksum.
    'hash',case when p_row->>'content_hash' like 'manual:%'
      then encode(sha256(convert_to('paid-manual-part-v1:'||(p_row->>'id'),'UTF8')),'hex')
      else p_row->>'content_hash' end,
    'confirmed_at',p_row->>'confirmed_at',
    'currency',p_row->'data'->>'currency','expense_cents',p_row->'data'->>'expenseCents',
    'total_cents',p_row->'data'->>'totalCents','inventory_usage_id',p_row->>'inventory_usage_id')
   ||case when p_row->>'content_hash' like 'manual:%'
    then jsonb_build_object('paid_on',p_row->'data'->>'date') else '{}'::jsonb end
  end
 else '{}'::jsonb end;
$$;

-- Keep a supplier document reserved even if its entry is voided. Send payment
-- corrections through the existing review path and never invent a vendor refund.
create unique index if not exists crm_paid_manual_part_document
 on public.parts_receipts (
   (lower(regexp_replace(btrim(data->>'supplier'),'[[:space:]]+',' ','g'))),
   (lower(regexp_replace(btrim(data->>'nestwisePaidReference'),'[[:space:]]+',' ','g')))
 )
 where content_hash like 'manual:%' and nullif(btrim(data->>'nestwisePaidReference'),'') is not null;

create or replace trigger nestwise_capture_parts after insert or update on public.parts_receipts
 for each row when (new.content_hash not like 'manual:%' or new.data ? 'nestwisePaidReference')
 execute function nestwise_integration.capture_evidence('parts_receipt');

commit;
