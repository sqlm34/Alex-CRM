begin;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='15s';
DO $$ BEGIN IF current_database()<>'neondb' OR current_user<>'neondb_owner' OR (select md5(prosrc) from pg_proc where oid='nestwise_integration.process_payment_reversal_projections(integer)'::regprocedure)<>'f01e60e668e30724e8f3b647800904fb' THEN RAISE EXCEPTION 'Reversal projection baseline drift'; END IF; END $$;
CREATE OR REPLACE FUNCTION nestwise_integration.process_payment_reversal_projections(p_limit integer DEFAULT 20)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'nestwise_integration', 'pg_temp'
AS $function$
declare c changes; old_payment jsonb; new_payment jsonb; changed integer; processed integer:=0;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'invalid_limit';end if;
 if not (select capture_enabled from configuration where singleton) then return 0;end if;
 for c in select x.* from changes x join order_streams s on s.job_id=x.job_id
  where x.capture_revision=s.processed_capture_revision+1 and x.source_kind='job'
   and (s.review_reason is null or s.review_reason in('payment_correction_requires_review','order_lifecycle_requires_review'))
  -- Acknowledged reversals must not starve behind unresolved, older jobs.
  order by case when exists (
    select 1 from payment_entry_reversals p
    join changes source on source.id=p.change_id
    join outbox reversal on reversal.id=p.reversal_event
    where source.job_id=x.job_id and source.capture_revision<x.capture_revision
      and reversal.status='acked' and reversal.receiver_status='posted'
      and x.after_data->'payments' @> jsonb_build_array(jsonb_build_object('id',source.source_id,'status','voided'))
  ) then 0 else 1 end, x.created_at,x.id limit p_limit for update of s skip locked
 loop
  if c.before_data->>'status' is distinct from c.after_data->>'status'
   or (c.before_data-'payments'-'paid') is distinct from (c.after_data-'payments'-'paid')
   or jsonb_array_length(c.before_data->'payments')<>jsonb_array_length(c.after_data->'payments') then continue;end if;
  select count(*) into changed from (
   (select value from jsonb_array_elements(c.before_data->'payments') except all
    select value from jsonb_array_elements(c.after_data->'payments'))
  ) differences;
  if changed<>1 then continue;end if;
  select value into old_payment from jsonb_array_elements(c.before_data->'payments')
   where value not in(select value from jsonb_array_elements(c.after_data->'payments'));
  select value into new_payment from jsonb_array_elements(c.after_data->'payments')
   where value not in(select value from jsonb_array_elements(c.before_data->'payments'));
  if old_payment->>'source' is distinct from 'offline' or new_payment->>'status' is distinct from 'voided'
   or old_payment->>'status' is distinct from 'succeeded' or new_payment->>'voided_at' is null
   or (old_payment-'status'-'voided_at') is distinct from (new_payment-'status'-'voided_at')
   or not exists(select 1 from payment_entry_reversals r join changes source on source.id=r.change_id
    join outbox reversal on reversal.id=r.reversal_event
    where reversal.status='acked' and reversal.receiver_status='posted' and source.job_id=c.job_id and source.source_id=old_payment->>'id'
     and source.capture_revision<c.capture_revision
     and (source.after_data->>'voided_at')::timestamptz=(new_payment->>'voided_at')::timestamptz
     and (source.after_data->>'amount_cents')::numeric=(new_payment->>'amount')::numeric*100)
   then continue;end if;
  update changes set processed_at=clock_timestamp() where id=c.id;
  update order_streams set processed_capture_revision=c.capture_revision,review_reason=null where job_id=c.job_id;
  processed:=processed+1;
 end loop;
 return processed;
end $function$
;
DO $guard$ BEGIN IF (select md5(prosrc) from pg_proc where oid='nestwise_integration.process_payment_reversal_projections(integer)'::regprocedure)<>md5($body$
declare c changes; old_payment jsonb; new_payment jsonb; changed integer; processed integer:=0;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'invalid_limit';end if;
 if not (select capture_enabled from configuration where singleton) then return 0;end if;
 for c in select x.* from changes x join order_streams s on s.job_id=x.job_id
  where x.capture_revision=s.processed_capture_revision+1 and x.source_kind='job'
   and (s.review_reason is null or s.review_reason in('payment_correction_requires_review','order_lifecycle_requires_review'))
  -- Acknowledged reversals must not starve behind unresolved, older jobs.
  order by case when exists (
    select 1 from payment_entry_reversals p
    join changes source on source.id=p.change_id
    join outbox reversal on reversal.id=p.reversal_event
    where source.job_id=x.job_id and source.capture_revision<x.capture_revision
      and reversal.status='acked' and reversal.receiver_status='posted'
      and x.after_data->'payments' @> jsonb_build_array(jsonb_build_object('id',source.source_id,'status','voided'))
  ) then 0 else 1 end, x.created_at,x.id limit p_limit for update of s skip locked
 loop
  if c.before_data->>'status' is distinct from c.after_data->>'status'
   or (c.before_data-'payments'-'paid') is distinct from (c.after_data-'payments'-'paid')
   or jsonb_array_length(c.before_data->'payments')<>jsonb_array_length(c.after_data->'payments') then continue;end if;
  select count(*) into changed from (
   (select value from jsonb_array_elements(c.before_data->'payments') except all
    select value from jsonb_array_elements(c.after_data->'payments'))
  ) differences;
  if changed<>1 then continue;end if;
  select value into old_payment from jsonb_array_elements(c.before_data->'payments')
   where value not in(select value from jsonb_array_elements(c.after_data->'payments'));
  select value into new_payment from jsonb_array_elements(c.after_data->'payments')
   where value not in(select value from jsonb_array_elements(c.before_data->'payments'));
  if old_payment->>'source' is distinct from 'offline' or new_payment->>'status' is distinct from 'voided'
   or old_payment->>'status' is distinct from 'succeeded' or new_payment->>'voided_at' is null
   or (old_payment-'status'-'voided_at') is distinct from (new_payment-'status'-'voided_at')
   or not exists(select 1 from payment_entry_reversals r join changes source on source.id=r.change_id
    join outbox reversal on reversal.id=r.reversal_event
    where reversal.status='acked' and reversal.receiver_status='posted' and source.job_id=c.job_id and source.source_id=old_payment->>'id'
     and source.capture_revision<c.capture_revision
     and (source.after_data->>'voided_at')::timestamptz=(new_payment->>'voided_at')::timestamptz
     and (source.after_data->>'amount_cents')::numeric=(new_payment->>'amount')::numeric*100)
   then continue;end if;
  update changes set processed_at=clock_timestamp() where id=c.id;
  update order_streams set processed_capture_revision=c.capture_revision,review_reason=null where job_id=c.job_id;
  processed:=processed+1;
 end loop;
 return processed;
end $body$) THEN RAISE EXCEPTION 'Reversal priority wrong'; END IF; END $guard$;
commit;
