begin;
-- A job cost with no invoice is not evidence of money paid on a particular date.
-- Exclude it from Nestwise capture without changing scanned receipt handling.
create or replace trigger nestwise_capture_parts after insert or update on public.parts_receipts
 for each row when (new.content_hash not like 'manual:%')
 execute function nestwise_integration.capture_evidence('parts_receipt');

-- The API writes through this function only after the capture guard is installed.
-- This is an invoker function: it grants no extra database privileges.
create function public.crm_add_manual_part_cost(
 p_id text, p_job_id text, p_attachment_id text, p_data jsonb, p_user_id text
) returns setof public.parts_receipts
language sql set search_path = pg_catalog, public as $$
 insert into public.parts_receipts
  (id, job_id, attachment_id, content_hash, status, data, created_by, confirmed_by, confirmed_at)
 values (p_id, p_job_id, p_attachment_id, 'manual:' || p_id, 'confirmed', p_data, p_user_id, p_user_id, now())
 on conflict (id) do nothing
 returning *;
$$;
commit;
