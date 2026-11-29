begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
alter table nestwise_integration.policy_resolutions drop constraint policy_resolutions_resolution_check;
alter table nestwise_integration.policy_resolutions add constraint policy_resolutions_resolution_check
 check(resolution in ('paid_receipt','inventory_non_cash','done','materialized_payment','unpaid_cancel_no_event'));
create or replace function nestwise_integration.process_changes(p_limit integer default 20) returns integer
language plpgsql security definer set search_path=nestwise_integration,pg_temp as $$
declare c changes; s order_streams; receipt jsonb; paid date; total integer; decision text;
begin
 total:=process_changes_before_income_policy(p_limit);
 if not (select capture_enabled and done_or_parts_enabled from configuration where singleton) then return total;end if;
 for c in select x.* from changes x join order_streams os on os.job_id=x.job_id
  where x.capture_revision=os.processed_capture_revision+1 and os.review_reason in ('source_requires_review','order_lifecycle_requires_review')
   and x.source_kind in ('job','parts_receipt','stripe_attempt')
  order by x.created_at,x.id limit p_limit for update of os skip locked
 loop
  decision:=null;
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
    p->>'status' is distinct from 'succeeded' or not exists(select 1 from outbox o where o.job_id=c.job_id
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
   insert into policy_resolutions(change_id,policy,resolution) values(c.id,'received-payments-v1',decision);
   total:=total+1;
  end if;
 end loop;
 return total;
end $$;
commit;
