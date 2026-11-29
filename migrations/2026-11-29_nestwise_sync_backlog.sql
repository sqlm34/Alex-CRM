begin;
-- Preserve the existing function privileges; only add aggregate delivery telemetry.
create or replace function nestwise_integration.sync_status(p_before text default null) returns jsonb
language sql security definer set search_path=nestwise_integration,pg_temp as $$
 select jsonb_build_object('capture_enabled',(select capture_enabled from configuration where singleton),
  'unprocessed', (select coalesce(sum(captured_revision - processed_capture_revision),0) from order_streams),
  'pending',(select count(*) from outbox where status in('pending','leased')),
  'failed',(select count(*) from outbox where status='dlq'),
  'review',(select count(*) from order_streams where review_reason is not null),
  'orders',coalesce((select jsonb_agg(to_jsonb(q) order by q.job_id) from (
   select s.job_id,s.captured_revision,s.processed_capture_revision,s.emitted_revision,s.review_reason,
    coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'revision',o.order_revision,'status',o.status,
      'attempts',o.attempts,'receiver_status',o.receiver_status,'acked_at',o.acked_at) order by o.order_revision desc)
      from (select * from outbox where job_id=s.job_id order by order_revision desc limit 10) o),'[]'::jsonb) events
   from order_streams s where p_before is null or s.job_id>p_before order by s.job_id limit 50
  ) q),'[]'::jsonb));
$$;
commit;
