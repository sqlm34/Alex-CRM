-- Preserve strict ordering while accounting for verified, unpublished no-op pairs.
-- No business records are changed by the migration; the normal dispatcher applies the rule.
DO $guarded_migration$
BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='nestwise_integration.process_changes(integer)'::regprocedure) = '9f406f3a11a789d2fd9b4d42b2d22aec' THEN
  RETURN;
 END IF;
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='nestwise_integration.process_changes(integer)'::regprocedure) <> '48202d27c2c42ee3e682a5260adfdc42' THEN
  RAISE EXCEPTION 'Unexpected Nestwise processor source; review migration against current source';
 END IF;
 ALTER TABLE nestwise_integration.policy_resolutions
 DROP CONSTRAINT policy_resolutions_policy_check,
 DROP CONSTRAINT policy_resolutions_resolution_check,
 ADD CONSTRAINT policy_resolutions_policy_check CHECK (policy IN ('done-or-parts-v1','received-payments-v1','revision-continuity-v1')),
 ADD CONSTRAINT policy_resolutions_resolution_check CHECK (resolution IN ('paid_receipt','inventory_non_cash','done','materialized_payment','unpaid_cancel_no_event','voided_inventory_pair_no_event','transient_done_pair_no_event'));
 EXECUTE $replace_processor$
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
 total:=process_attested_entry_error()+process_payment_reversal_projections(p_limit)+process_changes_before_income_policy(p_limit);
 if not (select capture_enabled and done_or_parts_enabled from configuration where singleton) then return total;end if;
 for c in select x.* from changes x join order_streams os on os.job_id=x.job_id
  left join review_rotation rotation on rotation.job_id=x.job_id and rotation.capture_revision=x.capture_revision
  where x.capture_revision=os.processed_capture_revision+1 and (os.review_reason in ('source_requires_review','order_lifecycle_requires_review')
   or (os.review_reason='payment_source_requires_review' and x.source_kind='job'
    and exists(select 1 from payment_entry_reversals pr join outbox e on e.id=pr.reversal_event
       where e.job_id=x.job_id and e.status='acked' and e.receiver_status='posted')))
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

$replace_processor$;
END;
$guarded_migration$;
