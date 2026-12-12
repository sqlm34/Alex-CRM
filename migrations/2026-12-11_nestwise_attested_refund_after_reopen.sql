-- Publish exactly one real refund only for an owner's explicit 'returned' attestation.
-- Accept status-only reopening only ahead of a separately attested refund.
-- This migration never runs the dispatcher or alters business rows.
DO $migration$
DECLARE current_hash text;
BEGIN
 SELECT md5(prosrc) INTO current_hash FROM pg_proc WHERE oid='nestwise_integration.process_changes(integer)'::regprocedure;
 IF current_hash='bef658f47aa20fa08caece0f0ea28856' THEN RETURN; END IF;
 IF current_hash IS DISTINCT FROM '9f406f3a11a789d2fd9b4d42b2d22aec' THEN RAISE EXCEPTION 'Unexpected Nestwise processor revision'; END IF;
 EXECUTE $helperddl$
CREATE OR REPLACE FUNCTION nestwise_integration.process_attested_customer_refund(p_limit integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=nestwise_integration,pg_temp AS $refund$
DECLARE candidate record;
BEGIN
 IF NOT (SELECT capture_enabled FROM configuration WHERE singleton) THEN RETURN 0; END IF;
 -- No stream row lock here: confirm_customer_refund locks job, payment, then stream.
 FOR candidate IN
  SELECT c.id,p.voided_by,p.void_reason,(p.voided_at AT TIME ZONE 'America/Indiana/Indianapolis')::date AS refund_date
  FROM changes c JOIN order_streams s ON s.job_id=c.job_id
  JOIN public.offline_payments p ON p.id::text=c.source_id AND p.job_id=c.job_id
  JOIN outbox o ON o.job_id=c.job_id AND o.body::jsonb->>'source_fact_id'='offline:'||c.source_id
  WHERE s.review_reason='offline_correction_requires_review' AND c.capture_revision=s.processed_capture_revision+1
    AND c.processed_at IS NULL AND c.source_kind='offline_payment' AND c.after_data->>'status'='voided'
    AND p.void_disposition='returned' AND p.voided_at IS NOT NULL
    AND nullif(btrim(p.voided_by),'') IS NOT NULL
    AND o.status='acked' AND o.receiver_status='posted' AND o.body::jsonb->>'type'='job.payment_recorded'
    AND NOT EXISTS (SELECT 1 FROM outbox a WHERE a.body::jsonb->>'reference_event_id'=o.id::text
      AND a.body::jsonb->>'type' IN ('job.customer_refund_issued','job.payment_entry_reversed'))
  ORDER BY c.created_at,c.id LIMIT least(greatest(p_limit,0),5)
 LOOP
  BEGIN
   PERFORM confirm_customer_refund(candidate.id,candidate.id,candidate.voided_by,candidate.refund_date,
     'Owner selected actual money already returned in CRM. '||coalesce(candidate.void_reason,''));
   RETURN 1;
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM NOT IN ('unsupported_customer_refund','refund_command_conflict') THEN RAISE; END IF;
  END;
 END LOOP;
 RETURN 0;
END
$refund$
$helperddl$;
 REVOKE ALL ON FUNCTION nestwise_integration.process_attested_customer_refund(integer) FROM PUBLIC;
 EXECUTE $processddl$
CREATE OR REPLACE FUNCTION nestwise_integration.process_changes(p_limit integer DEFAULT 20)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'nestwise_integration', 'pg_temp'
AS $function$
declare c changes; successor changes; s order_streams; receipt jsonb; paid date; total integer; decision text;
begin
 -- Resolve at most one explicit attestation before the general processor takes
 -- stream locks. The reversal function itself locks job, payment, then stream.
 total:=process_attested_customer_refund(p_limit)+process_attested_entry_error()+process_payment_reversal_projections(p_limit)+process_changes_before_income_policy(p_limit);
 if not (select capture_enabled and done_or_parts_enabled from configuration where singleton) then return total;end if;
 for c in select x.* from changes x join order_streams os on os.job_id=x.job_id
  left join review_rotation rotation on rotation.job_id=x.job_id and rotation.capture_revision=x.capture_revision
  where x.capture_revision=os.processed_capture_revision+1 and (os.review_reason in ('source_requires_review','order_lifecycle_requires_review')
   or (os.review_reason='payment_source_requires_review' and x.source_kind='job'
    and exists(select 1 from payment_entry_reversals pr join outbox e on e.id=pr.reversal_event
       where e.job_id=x.job_id and e.status='acked' and e.receiver_status='posted'))
   or (os.review_reason in ('payment_source_requires_review','payment_correction_requires_review') and x.source_kind='job'
    and exists(select 1 from customer_refunds cf join outbox e on e.id=cf.refund_event
       where e.job_id=x.job_id and (e.status in ('pending','leased') or (e.status='acked' and e.receiver_status='posted')))))
   and x.source_kind in ('job','parts_receipt','stripe_attempt')
  -- Unvisited heads first, then least recently attempted. Ready parts retain
  -- priority among unvisited heads. This changes scheduling, not eligibility.
  order by rotation.attempt_order nulls first,case when x.source_kind='parts_receipt' and exists (
    select 1 from public.parts_receipts candidate_receipt
    where candidate_receipt.id::text=x.source_id and candidate_receipt.job_id=x.job_id
      and source_projection('parts_receipt',to_jsonb(candidate_receipt))=x.after_data
      and (nullif(to_jsonb(candidate_receipt)->>'inventory_usage_id','') is not null
        or (coalesce(x.before_data->>'status','')<>'confirmed'
          and x.after_data->>'status'='confirmed' and x.after_data->>'deleted_at' is null
          and x.after_data->>'currency'='USD'
          and coalesce(x.after_data->>'hash','')~'^[a-f0-9]{64}$'
          and coalesce(x.after_data->>'expense_cents','')~'^[1-9][0-9]{0,15}$'
          and coalesce(candidate_receipt.data->>'date','')~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'))
  ) then 0 else 1 end,x.created_at,x.id limit p_limit for update of os skip locked
 loop
  -- The stream row is already locked. Mark before branches that may CONTINUE.
  insert into review_rotation(job_id,capture_revision) values(c.job_id,c.capture_revision)
   on conflict(job_id) do update set capture_revision=excluded.capture_revision,attempt_order=excluded.attempt_order;
  decision:=null;
  -- Collapse only adjacent, unpublished noncash stock reversals and exact
  -- transient completion round-trips. Keep both original captures and audit
  -- rows. A receipt already emitted, a changed amount or a real reopen is not
  -- eligible. These branches run under the existing per-order stream lock.
  if c.source_kind in ('parts_receipt','job') then
   select * into successor from changes
    where job_id=c.job_id and capture_revision=c.capture_revision+1 and processed_at is null;
   if found and successor.before_data is not distinct from c.after_data
    and not exists(select 1 from outbox o where o.change_id in(c.id,successor.id))
    and not exists(select 1 from policy_resolutions pr where pr.change_id in(c.id,successor.id))
   then
    if c.source_kind='parts_receipt' and successor.source_kind='parts_receipt'
     and c.source_id=successor.source_id and c.before_data='{}'::jsonb
     and c.after_data->>'status'='confirmed' and successor.after_data->>'status'='voided'
     and nullif(c.after_data->>'inventory_usage_id','') is not null
     and c.after_data->>'deleted_at' is null and successor.after_data->>'deleted_at' is null
     and (c.after_data-'status') is not distinct from (successor.after_data-'status')
     and (select count(*) from changes h where h.job_id=c.job_id and h.source_kind='parts_receipt' and h.source_id=c.source_id)=2
     and exists(select 1 from public.parts_receipts r where r.id::text=c.source_id and r.job_id=c.job_id
      and source_projection('parts_receipt',to_jsonb(r))=successor.after_data)
     and not exists(select 1 from outbox o where o.job_id=c.job_id
      and o.body::jsonb->>'source_fact_id'='receipt:'||c.source_id)
    then decision:='voided_inventory_pair_no_event';
    elsif c.source_kind='job' and successor.source_kind='job' and c.source_id=successor.source_id
     and c.before_data->>'status' in ('new','scheduled') and c.after_data->>'status'='complete'
     and (c.before_data-'status') is not distinct from (c.after_data-'status')
     and successor.after_data is not distinct from c.before_data
     and not exists(select 1 from outbox o where o.job_id=c.job_id
      and o.body::jsonb->>'type' in ('job.voided','job.financials_finalized','job.reopened'))
    then decision:='transient_done_pair_no_event';
    end if;
    if decision is not null then
     update changes set processed_at=clock_timestamp() where id in(c.id,successor.id);
     update order_streams set processed_capture_revision=successor.capture_revision,review_reason=null where job_id=c.job_id;
     insert into policy_resolutions(change_id,policy,resolution)
       values(c.id,'revision-continuity-v1',decision),(successor.id,'revision-continuity-v1',decision);
     delete from review_rotation where job_id=c.job_id;
     total:=total+2;
     continue;
    end if;
   end if;
  end if;
  if c.source_kind='job' and c.before_data->>'status'='new' and c.after_data->>'status'='canceled'
   and c.capture_revision=1 and c.before_data->'paid'='false'::jsonb and c.before_data->'payments'='[]'::jsonb
   and (c.before_data-'status') is not distinct from (c.after_data-'status')
   and not exists(select 1 from outbox o where o.job_id=c.job_id)
   and exists(select 1 from public.jobs j where j.id=c.job_id and j.status='complete')
   and exists(select 1 from changes p join public.offline_payments op on op.id::text=p.source_id and op.job_id=p.job_id
     where p.job_id=c.job_id and p.capture_revision>c.capture_revision and p.source_kind='offline_payment'
       and p.before_data='{}'::jsonb and p.after_data->>'status'='succeeded' and op.status='succeeded'
       and op.amount_cents>0 and op.payment_date is not null
       and offline_snapshot(op)=p.after_data) then
   -- The order had no financial activity when it was canceled. Recording a
   -- terminal financial void here would suppress a later verified receipt.
   update changes set processed_at=clock_timestamp() where id=c.id;
   update order_streams set processed_capture_revision=c.capture_revision,review_reason=null where job_id=c.job_id;
   decision:='unpaid_cancel_no_event';
  elsif c.source_kind='job' and c.before_data->>'status'='canceled' and c.after_data->>'status'='scheduled'
   and (c.before_data-'status') is not distinct from (c.after_data-'status')
   and exists(select 1 from changes first_change join policy_resolutions pr on pr.change_id=first_change.id
     where first_change.job_id=c.job_id and first_change.capture_revision=1
       and pr.policy='received-payments-v1' and pr.resolution='unpaid_cancel_no_event')
   and not exists(select 1 from outbox o where o.job_id=c.job_id
     and o.body::jsonb->>'type' in ('job.voided','job.financials_finalized','job.reopened')) then
   update changes set processed_at=clock_timestamp() where id=c.id;
   update order_streams set processed_capture_revision=c.capture_revision,review_reason=null where job_id=c.job_id;
   decision:='unpaid_cancel_no_event';
  elsif c.source_kind='stripe_attempt' then
   select to_jsonb(a) into receipt from public.stripe_payment_attempts a where a.id::text=c.source_id and a.job_id=c.job_id;
   if receipt is null or source_projection('stripe_attempt',receipt) is distinct from c.after_data
    or c.after_data->>'recorded_at' is null then continue;end if;
   begin
    paid:=((c.after_data->>'recorded_at')::timestamptz at time zone 'America/Indiana/Indianapolis')::date;
    perform confirm_source(gen_random_uuid(),c.id,'policy:received-payments-v1',paid,
     'Owner policy: validated succeeded card payment is income when actually received.');
    decision:='materialized_payment';
   exception when invalid_datetime_format or datetime_field_overflow then continue;
    when raise_exception then if SQLERRM not in ('unsupported_source_review','review_conflict') then raise;end if;
   end;
  elsif c.source_kind='parts_receipt' then
   select to_jsonb(r) into receipt from public.parts_receipts r where r.id::text=c.source_id and r.job_id=c.job_id;
   if receipt is null or source_projection('parts_receipt',receipt) is distinct from c.after_data then continue;end if;
   if nullif(receipt->>'inventory_usage_id','') is not null then
    -- Immutable job-cost evidence retained; do not invent another cash purchase.
    update changes set processed_at=clock_timestamp() where id=c.id;
    update order_streams set processed_capture_revision=c.capture_revision,review_reason=null where job_id=c.job_id;
    decision:='inventory_non_cash';
   elsif coalesce(c.before_data->>'status','')<>'confirmed' and c.after_data->>'status'='confirmed'
    and coalesce(receipt->'data'->>'date','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    begin
     paid:=(receipt->'data'->>'date')::date;
     if to_char(paid,'YYYY-MM-DD') is distinct from receipt->'data'->>'date' then continue;end if;
     perform confirm_source(gen_random_uuid(),c.id,'policy:done-or-parts-v1',paid,
      'Owner policy: confirmed purchase is paid on receipt date.');
     decision:='paid_receipt';
    exception when invalid_datetime_format or datetime_field_overflow then continue;
     when raise_exception then if SQLERRM not in ('unsupported_source_review','review_conflict') then raise;end if;
    end;
   end if;
  elsif c.source_kind='job' and c.before_data->>'status'=c.after_data->>'status'
   and (c.before_data-'payments'-'paid') is not distinct from (c.after_data-'payments'-'paid')
   and jsonb_typeof(c.before_data->'payments')='array' and jsonb_typeof(c.after_data->'payments')='array'
   and jsonb_array_length(c.before_data->'payments')=jsonb_array_length(c.after_data->'payments')
   and (select count(distinct p->>'id') from jsonb_array_elements(c.before_data->'payments') p)=jsonb_array_length(c.before_data->'payments')
   and (select count(distinct p->>'id') from jsonb_array_elements(c.after_data->'payments') p)=jsonb_array_length(c.after_data->'payments')
   and exists (select 1 from jsonb_array_elements(c.after_data->'payments') a
     join jsonb_array_elements(c.before_data->'payments') b on b->>'id'=a->>'id' where a<>b)
   and not exists (
     select 1 from jsonb_array_elements(c.after_data->'payments') a
     where not exists (
       select 1 from jsonb_array_elements(c.before_data->'payments') b where b->>'id'=a->>'id'
       and (b=a or (b->>'status'='succeeded' and a->>'status'='voided' and a->>'source'='offline'
         and (b-'status'-'voided_at')=(a-'status'-'voided_at')
         and exists (select 1 from customer_refunds cf join changes prior_change on prior_change.id=cf.change_id
           join outbox r on r.id=cf.refund_event
           where prior_change.job_id=c.job_id and prior_change.source_id=a->>'id'
           and prior_change.capture_revision<c.capture_revision
           and (r.status in ('pending','leased') or (r.status='acked' and r.receiver_status='posted'))
           and (prior_change.after_data->>'voided_at')::timestamptz=(a->>'voided_at')::timestamptz
           and (r.body::jsonb->>'amount_cents')::numeric=case when a->>'amount' ~ '^[0-9]+([.][0-9]{1,2})?$' then (a->>'amount')::numeric*100 end)))))
  then
   update changes set processed_at=clock_timestamp() where id=c.id;
   update order_streams set processed_capture_revision=c.capture_revision,review_reason=null where job_id=c.job_id;
   decision:='materialized_payment';
  elsif c.source_kind='job' and c.before_data->>'status'=c.after_data->>'status'
   and (c.before_data-'payments'-'paid') is not distinct from (c.after_data-'payments'-'paid')
   and not exists(select 1 from jsonb_array_elements(c.before_data->'payments') p
    where not exists(select 1 from jsonb_array_elements(c.after_data->'payments') q where q=p))
   and not exists(select 1 from jsonb_array_elements(c.after_data->'payments') p where
    (p->>'status' is distinct from 'succeeded'
     and not (p->>'status'='voided' and p->>'source'='offline' and exists(
       select 1 from payment_entry_reversals r join changes prior_change on prior_change.id=r.change_id
       join outbox reversal on reversal.id=r.reversal_event
       where prior_change.job_id=c.job_id and prior_change.source_id=p->>'id' and prior_change.capture_revision<c.capture_revision
        and reversal.status='acked' and reversal.receiver_status='posted'
        and (prior_change.after_data->>'voided_at')::timestamptz=(p->>'voided_at')::timestamptz
        and (prior_change.after_data->>'amount_cents')::numeric=case when p->>'amount' ~ '^[0-9]+([.][0-9]{1,2})?$' then (p->>'amount')::numeric*100 end)))
    or not exists(select 1 from outbox o where o.job_id=c.job_id
     and o.body::jsonb->>'type'='job.payment_recorded'
     and o.body::jsonb->>'source_fact_id'=case when p->>'source'='offline' then 'offline:'||(p->>'id')
      when p->>'source'='stripe_terminal' then 'stripe:'||(p->>'payment_intent_id') end
     and (o.body::jsonb->>'amount_cents')::numeric=case when p->>'amount' ~ '^[0-9]+([.][0-9]{1,2})?$' then (p->>'amount')::numeric*100 end)) then
   update changes set processed_at=clock_timestamp() where id=c.id;
   update order_streams set processed_capture_revision=c.capture_revision,review_reason=null where job_id=c.job_id;
   decision:='materialized_payment';
  elsif c.source_kind='job' and c.before_data->>'status'='complete'
   and c.after_data->>'status' in ('scheduled','new')
   and (c.before_data-'status') is not distinct from (c.after_data-'status')
   and exists (
    select 1 from changes later join public.offline_payments p
      on p.id::text=later.source_id and p.job_id=later.job_id
    where later.job_id=c.job_id and later.capture_revision>c.capture_revision and later.processed_at is null
      and later.source_kind='offline_payment' and later.before_data->>'status'='succeeded'
      and later.after_data->>'status'='voided' and p.void_disposition='returned'
      and offline_snapshot(p)=later.after_data
   ) then
   begin
    perform confirm_lifecycle(c.id,c.id,'policy:reopen-after-done-v1','reopen',
      'Status-only reopening ahead of a separately attested offline refund; reopening does not move money.');
    delete from review_rotation where job_id=c.job_id;
    total:=total+1;
    continue;
   exception when raise_exception then if SQLERRM not in ('unsupported_source_review','review_conflict') then raise;end if;
   end;
  elsif c.source_kind='job' and c.after_data->>'status'='complete'
   and c.before_data->>'status' is distinct from c.after_data->>'status'
   and c.before_data->'payments' is not distinct from c.after_data->'payments'
   and exists(select 1 from public.jobs j where j.id=c.job_id and j.status='complete') then
   begin
    perform confirm_lifecycle(gen_random_uuid(),c.id,'policy:done-or-parts-v1','finalize','Owner policy: Done confirms completed order financials.');
    decision:='done';
   exception when raise_exception then if SQLERRM not in ('unsupported_source_review','review_conflict') then raise;end if;
   end;
  end if;
  if decision is not null then
   delete from review_rotation where job_id=c.job_id;
   insert into policy_resolutions(change_id,policy,resolution) values(c.id,'received-payments-v1',decision);
   total:=total+1;
  end if;
 end loop;
 return total;
end $function$

$processddl$;
END
$migration$;
