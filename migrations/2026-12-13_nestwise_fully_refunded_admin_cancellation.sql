-- Fully refunded orders retain their receipt and refund journal. The receiving
-- system intentionally rejects a financial void when historical ledgers exist.
-- Consume only a terminal, status-only CRM cancellation after an exact
-- fully-offset finalization; retain an independent append-only audit record.
CREATE TABLE IF NOT EXISTS nestwise_integration.fully_refunded_admin_cancellations (
  change_id uuid PRIMARY KEY REFERENCES nestwise_integration.changes(id),
  finalization_event_id uuid NOT NULL REFERENCES nestwise_integration.outbox(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON TABLE nestwise_integration.fully_refunded_admin_cancellations FROM public;

CREATE OR REPLACE FUNCTION nestwise_integration.process_fully_refunded_admin_cancellations(p_limit integer DEFAULT 20)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO nestwise_integration, pg_temp AS $$
DECLARE c record; processed integer := 0;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'invalid_limit'; END IF;
 IF NOT (SELECT capture_enabled AND done_or_parts_enabled FROM configuration WHERE singleton) THEN RETURN 0; END IF;
 FOR c IN
   SELECT x.id, x.job_id, x.capture_revision, f.id finalization_id
   FROM order_streams s
   JOIN changes x ON x.job_id=s.job_id AND x.capture_revision=s.processed_capture_revision+1
   JOIN public.jobs j ON j.id=x.job_id AND j.status='canceled'
   JOIN outbox f ON f.job_id=x.job_id AND f.order_revision=s.emitted_revision
   WHERE x.capture_revision=s.captured_revision AND x.processed_at IS NULL
     AND (s.review_reason IS NULL OR s.review_reason='order_lifecycle_requires_review')
     AND x.source_kind='job' AND x.before_data->>'status'='complete' AND x.after_data->>'status'='canceled'
     AND (x.before_data-'status') IS NOT DISTINCT FROM (x.after_data-'status')
     AND (f.status IN ('pending','leased') OR (f.status='acked' AND f.receiver_status='asserted'))
     AND f.body::jsonb->>'type'='job.financials_finalized'
     AND f.body::jsonb->'totals'->>'payments_cents' ~ '^[1-9][0-9]*$'
     AND f.body::jsonb->'totals'->>'payments_cents'=f.body::jsonb->'totals'->>'refunds_cents'
     AND f.body::jsonb->'totals'->>'parts_net_cents'='0'
     AND f.body::jsonb->'totals'->>'fees_net_cents'='0'
     AND EXISTS (
       SELECT 1 FROM customer_refunds cr JOIN outbox refund ON refund.id=cr.refund_event
       WHERE refund.job_id=x.job_id AND refund.order_revision<f.order_revision
         AND refund.body::jsonb->>'type'='job.customer_refund_issued'
         AND (refund.status IN ('pending','leased') OR (refund.status='acked' AND refund.receiver_status='posted'))
     )
     AND NOT EXISTS (SELECT 1 FROM outbox event WHERE event.change_id=x.id OR (event.job_id=x.job_id AND event.status='dlq'))
   ORDER BY x.created_at,x.id LIMIT p_limit FOR UPDATE OF s SKIP LOCKED
 LOOP
   INSERT INTO fully_refunded_admin_cancellations(change_id,finalization_event_id)
     VALUES(c.id,c.finalization_id) ON CONFLICT DO NOTHING;
   IF NOT FOUND THEN CONTINUE; END IF;
   UPDATE changes SET processed_at=clock_timestamp() WHERE id=c.id;
   UPDATE order_streams SET processed_capture_revision=c.capture_revision,review_reason=NULL WHERE job_id=c.job_id;
   DELETE FROM review_rotation WHERE job_id=c.job_id;
   processed:=processed+1;
 END LOOP;
 RETURN processed;
END $$;
REVOKE ALL ON FUNCTION nestwise_integration.process_fully_refunded_admin_cancellations(integer) FROM public;

-- Add one bounded non-monetary reconciliation pass after the existing
-- processor. Refuse a changed or unrecognized production definition.
DO $$
DECLARE definition text; anchor constant text := 'process_changes_before_income_policy(p_limit);';
BEGIN
 SELECT pg_get_functiondef('nestwise_integration.process_changes(integer)'::regprocedure) INTO definition;
 IF position('process_fully_refunded_admin_cancellations(p_limit)' in definition)>0 THEN RETURN; END IF;
 IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 THEN RAISE EXCEPTION 'Unexpected Nestwise processor definition; migration not applied'; END IF;
 EXECUTE replace(definition,anchor,'process_changes_before_income_policy(p_limit)+process_fully_refunded_admin_cancellations(p_limit);');
END $$;
