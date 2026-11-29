begin;
-- Deploy compatible Nestwise receiver before enabling the owner operation.
-- This does not edit the CRM payment itself.
create table nestwise_integration.payment_entry_reversals(
 id uuid primary key, change_id uuid not null unique references nestwise_integration.changes,
 payment_event uuid not null unique references nestwise_integration.outbox,
 reversal_event uuid not null unique references nestwise_integration.outbox,
 actor text not null, evidence text not null, created_at timestamptz not null default clock_timestamp()
);
create trigger immutable_payment_entry_reversals before update or delete on nestwise_integration.payment_entry_reversals
 for each row execute function nestwise_integration.immutable();
revoke all on nestwise_integration.payment_entry_reversals from public;

create function nestwise_integration.confirm_payment_entry_reversal(p_command uuid,p_change uuid,p_actor text,p_evidence text)
returns uuid language plpgsql security definer set search_path=nestwise_integration,pg_temp as $$
declare c changes; s order_streams; prior payment_entry_reversals; original outbox;
 source public.offline_payments; event_id uuid; body text;
begin
 if p_command is null or p_change is null or p_actor is null or length(trim(p_actor)) not between 1 and 128
  or p_evidence is null or length(trim(p_evidence)) not between 10 and 1000
  then raise exception 'invalid_payment_entry_reversal';end if;
 select * into c from changes where id=p_change;
 if not found or c.source_kind<>'offline_payment' then raise exception 'unsupported_payment_entry_reversal';end if;
 -- Same lock order as source writes: job, payment, stream. Never rewrite them.
 perform 1 from public.jobs where id=c.job_id for update;
 select * into source from public.offline_payments where id::text=c.source_id and job_id=c.job_id for update;
 if not found then raise exception 'unsupported_payment_entry_reversal';end if;
 select * into s from order_streams where job_id=c.job_id for update;
 select * into prior from payment_entry_reversals where id=p_command;
 if found then
  if (prior.change_id,prior.actor,prior.evidence) is distinct from
   (p_change,p_actor,trim(p_evidence)) then raise exception 'entry_reversal_command_conflict';end if;
  return prior.id;
 end if;
 if not (select capture_enabled from configuration where singleton)
  or c.processed_at is not null or c.capture_revision<>s.processed_capture_revision+1
  or s.review_reason is distinct from 'offline_correction_requires_review'
  or c.before_data->>'status' is distinct from 'succeeded' or c.after_data->>'status' is distinct from 'voided'
  or c.after_data->>'voided_at' is null
  or (c.before_data-'status'-'voided_at') is distinct from (c.after_data-'status'-'voided_at')
  or source.method is distinct from 'check'
  or lower(btrim(coalesce(source.void_reason,''))) is distinct from 'wrong payment'
  or offline_snapshot(source) is distinct from c.after_data
  then raise exception 'unsupported_payment_entry_reversal';end if;
 select * into original from outbox o where o.job_id=c.job_id
  and o.body::jsonb->>'source_fact_id'='offline:'||c.source_id
  and o.body::jsonb->>'type'='job.payment_recorded';
 if not found or original.status<>'acked' or original.receiver_status is distinct from 'posted'
  or original.body::jsonb->>'currency' is distinct from 'USD'
  or (original.body::jsonb->>'amount_cents')::bigint is distinct from source.amount_cents
  or original.body::jsonb->>'paid_at' is distinct from source.payment_date::text||'T00:00:00.000Z'
  or (select count(*) from outbox o where o.job_id=c.job_id and o.body::jsonb->>'source_fact_id'='offline:'||c.source_id)<>1
  or exists(select 1 from outbox o where o.body::jsonb->>'reference_event_id'=original.id::text
    and o.body::jsonb->>'type' in ('job.customer_refund_issued','job.payment_entry_reversed'))
  then raise exception 'unsupported_payment_entry_reversal';end if;
 event_id:=gen_random_uuid();
 body:=jsonb_build_object('schema_version',1,'source_event_id',event_id,'source_order_id',c.job_id,
  'source_fact_id','entry-reversal:offline:'||c.source_id,'order_revision',s.emitted_revision+1,
  'type','job.payment_entry_reversed','currency','USD','amount_cents',source.amount_cents,
  'reference_event_id',original.id,
  'occurred_at',to_char(c.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'paid_at',original.body::jsonb->>'paid_at')::text;
 insert into outbox(id,job_id,order_revision,change_id,body,body_hash)
  values(event_id,c.job_id,s.emitted_revision+1,c.id,body,encode(sha256(convert_to(body,'UTF8')),'hex'));
 insert into payment_entry_reversals(id,change_id,payment_event,reversal_event,actor,evidence)
  values(p_command,c.id,original.id,event_id,p_actor,trim(p_evidence));
 update changes set processed_at=clock_timestamp() where id=c.id;
 update order_streams set processed_capture_revision=c.capture_revision,
  emitted_revision=s.emitted_revision+1,review_reason=null where job_id=c.job_id;
 return p_command;
exception when unique_violation then raise exception 'entry_reversal_command_conflict';
end $$;

create or replace function nestwise_integration.confirm_lifecycle(p_command uuid,p_change uuid,p_actor text,p_action text,p_evidence text)
returns uuid language plpgsql security definer set search_path=nestwise_integration,pg_temp as $$
declare c changes;s order_streams;prior lifecycle_reviews;kind text;last_kind text;
 totals jsonb;payments numeric;parts numeric;fees numeric;refunds numeric;event_id uuid;body text;
begin
 if p_command is null or p_change is null or p_actor is null or length(p_actor) not between 1 and 128
  or p_action is null or p_action not in ('finalize','reopen','void')
  or p_evidence is null or length(trim(p_evidence)) not between 10 and 1000 then raise exception 'invalid_source_review';end if;
 select * into c from changes where id=p_change;
 if not found then raise exception 'review_conflict';end if;
 select * into s from order_streams where job_id=c.job_id for update;
 select * into prior from lifecycle_reviews where id=p_command;
 if found then
  if (prior.change_id,prior.actor,prior.action,prior.evidence) is distinct from (p_change,p_actor,p_action,trim(p_evidence)) then raise exception 'review_conflict';end if;
  return prior.id;
 end if;
 if not (select capture_enabled from configuration where singleton) or c.processed_at is not null
  or c.capture_revision<>s.processed_capture_revision+1 or s.review_reason is distinct from 'order_lifecycle_requires_review'
  or c.source_kind<>'job' or c.before_data->>'status' is not distinct from c.after_data->>'status'
  or c.before_data->'payments' is distinct from c.after_data->'payments'
  or c.job_id!~'^[A-Za-z0-9_.:-]{1,128}$' then raise exception 'review_conflict';end if;
 select o.body::jsonb->>'type' into last_kind from outbox o where o.job_id=c.job_id
  and o.body::jsonb->>'type' in ('job.financials_finalized','job.reopened','job.voided') order by order_revision desc limit 1;
 if last_kind='job.voided' then raise exception 'unsupported_source_review';end if;
 if p_action='finalize' and c.after_data->>'status'='complete' then kind:='job.financials_finalized';
 elsif p_action='void' and c.after_data->>'status'='canceled' then kind:='job.voided';
 elsif p_action='reopen' and c.before_data->>'status'='complete'
  and c.after_data->>'status' not in ('complete','canceled') and last_kind='job.financials_finalized' then kind:='job.reopened';
 else raise exception 'unsupported_source_review';end if;
 if exists(select 1 from outbox o where o.job_id=c.job_id and o.body::jsonb->>'type' not in
  ('job.payment_recorded','job.payment_entry_reversed','job.customer_refund_issued','job.part_cost_recorded','job.processor_fee_recorded','job.cost_corrected','job.financials_finalized','job.reopened'))
  then raise exception 'unsupported_source_review';end if;
 select coalesce(sum(case o.body::jsonb->>'type'
   when 'job.payment_recorded' then (o.body::jsonb->>'amount_cents')::numeric
   when 'job.payment_entry_reversed' then -(o.body::jsonb->>'amount_cents')::numeric else 0 end),0),
  coalesce(sum(case when o.body::jsonb->>'type'='job.part_cost_recorded' then (o.body::jsonb->>'amount_cents')::numeric
   when o.body::jsonb->>'type'='job.cost_corrected' then (o.body::jsonb->>'amount_cents')::numeric-(r.body::jsonb->>'amount_cents')::numeric else 0 end),0),
  coalesce(sum((o.body::jsonb->>'amount_cents')::numeric) filter(where o.body::jsonb->>'type'='job.processor_fee_recorded'),0),
  coalesce(sum((o.body::jsonb->>'amount_cents')::numeric) filter(where o.body::jsonb->>'type'='job.customer_refund_issued'),0)
 into payments,parts,fees,refunds from outbox o left join outbox r on r.id=(o.body::jsonb->>'reference_event_id')::uuid where o.job_id=c.job_id;
 if least(payments,parts,fees,refunds)<0 or greatest(payments,parts,fees,refunds)>9007199254740991
  or (p_action='void' and (payments<>0 or parts<>0 or fees<>0)) then raise exception 'unsupported_source_review';end if;
 totals:=jsonb_build_object('payments_cents',payments,'refunds_cents',refunds,'parts_net_cents',parts,'fees_net_cents',fees);
 event_id:=gen_random_uuid();
 body:=(jsonb_build_object('schema_version',1,'source_event_id',event_id,'source_order_id',c.job_id,
  'source_fact_id','lifecycle:'||c.id,'order_revision',s.emitted_revision+1,'type',kind,'currency','USD',
  'occurred_at',to_char(c.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'paid_at',null)
  ||case when p_action='finalize' then jsonb_build_object('totals',totals) else '{}'::jsonb end)::text;
 insert into outbox(id,job_id,order_revision,change_id,body,body_hash)
  values(event_id,c.job_id,s.emitted_revision+1,c.id,body,encode(sha256(convert_to(body,'UTF8')),'hex'));
 insert into lifecycle_reviews(id,change_id,actor,action,evidence,event_id) values(p_command,p_change,p_actor,p_action,trim(p_evidence),event_id);
 update changes set processed_at=clock_timestamp() where id=c.id;
 update order_streams set processed_capture_revision=c.capture_revision,emitted_revision=s.emitted_revision+1,review_reason=null where job_id=c.job_id;
 return p_command;
exception when unique_violation then raise exception 'review_conflict';
end $$;
revoke all on function nestwise_integration.confirm_payment_entry_reversal(uuid,uuid,text,text) from public;

create function nestwise_integration.process_payment_reversal_projections(p_limit integer default 20) returns integer
language plpgsql security definer set search_path=nestwise_integration,pg_temp as $$
declare c changes; old_payment jsonb; new_payment jsonb; changed integer; processed integer:=0;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'invalid_limit';end if;
 if not (select capture_enabled from configuration where singleton) then return 0;end if;
 for c in select x.* from changes x join order_streams s on s.job_id=x.job_id
  where x.capture_revision=s.processed_capture_revision+1 and x.source_kind='job'
   and (s.review_reason is null or s.review_reason in('payment_correction_requires_review','order_lifecycle_requires_review'))
  order by x.created_at,x.id limit p_limit for update of s skip locked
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
end $$;

create or replace function nestwise_integration.process_changes(p_limit integer default 20) returns integer
language plpgsql security definer set search_path=nestwise_integration,pg_temp as $$
declare c changes; s order_streams; receipt jsonb; paid date; total integer; decision text;
begin
 total:=process_payment_reversal_projections(p_limit)+process_changes_before_income_policy(p_limit);
 if not (select capture_enabled and done_or_parts_enabled from configuration where singleton) then return total;end if;
 for c in select x.* from changes x join order_streams os on os.job_id=x.job_id
  where x.capture_revision=os.processed_capture_revision+1 and (os.review_reason in ('source_requires_review','order_lifecycle_requires_review')
   or (os.review_reason='payment_source_requires_review' and x.source_kind='job'
    and exists(select 1 from payment_entry_reversals pr join outbox e on e.id=pr.reversal_event
       where e.job_id=x.job_id and e.status='acked' and e.receiver_status='posted')))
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
   insert into policy_resolutions(change_id,policy,resolution) values(c.id,'received-payments-v1',decision);
   total:=total+1;
  end if;
 end loop;
 return total;
end $$;

revoke all on function nestwise_integration.process_payment_reversal_projections(integer) from public;

create or replace function nestwise_integration.claim_delivery(p_limit integer default 10) returns setof nestwise_integration.outbox
language plpgsql security definer set search_path=nestwise_integration,pg_temp as $$
begin
 if p_limit is null or p_limit not between 1 and 20 then raise exception 'invalid_limit';end if;
 with expired as (
   update outbox set status='dlq',lease_until=null where status='leased' and attempts>=12 and lease_until<clock_timestamp()
   returning id,attempts,lease_id
 ) insert into delivery_attempts(event_id,attempt,lease_id,http_status,outcome) select id,attempts,lease_id,null,'lease_exhausted' from expired;
 return query with selected as (
  select o.id from outbox o join order_streams s on s.job_id=o.job_id
  where (s.review_reason is null or (s.review_reason in ('payment_correction_requires_review','order_lifecycle_requires_review','payment_source_requires_review','source_requires_review')
    and o.body::jsonb->>'type'='job.payment_entry_reversed'
    and exists(select 1 from payment_entry_reversals review where review.reversal_event=o.id)))
    and o.attempts<12 and
    (o.status='pending' and o.next_attempt_at<=clock_timestamp() or o.status='leased' and o.lease_until<clock_timestamp())
    and not exists(select 1 from outbox earlier where earlier.job_id=o.job_id and earlier.order_revision<o.order_revision and earlier.status<>'acked')
  order by o.created_at,o.id for update of o skip locked limit p_limit
 ) update outbox o set status='leased',attempts=o.attempts+1,lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes'
   from selected where o.id=selected.id returning o.*;
end $$;

commit;
