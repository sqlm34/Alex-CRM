import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
const databaseURL=process.env.NESTWISE_CRM_TEST_DATABASE_URL;
function validatedDatabaseURL(){
 const url=new URL(databaseURL);
 assert.ok(['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname==='/nestwise_crm_test','Only a disposable local nestwise_crm_test database is allowed');
 return url.href;
}

async function fixture() {
  let db;
  if(databaseURL){
    const client=new pg.Client({connectionString:validatedDatabaseURL()});await client.connect();
    await client.query('DROP SCHEMA IF EXISTS nestwise_integration CASCADE; DROP TABLE IF EXISTS public.offline_payments,public.stripe_payment_attempts,public.parts_receipts,public.jobs CASCADE');
    db={query:(...args)=>client.query(...args),exec:q=>client.query(q),close:()=>client.end(),transaction:async task=>{
      await client.query('BEGIN');try{const result=await task(db);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK');throw error;}
    }};
  }else db = new PGlite();
  await db.exec(`create table jobs(id text primary key,payments jsonb default '[]',status text default 'new',paid boolean default false);`);
  await db.exec(`create table offline_payments(id uuid primary key,job_id text references jobs,amount_cents integer,payment_date date,status text,method text,created_at timestamptz default now(),voided_at timestamptz,note text,void_reason text,voided_by text);`);
  await db.exec(`create table stripe_payment_attempts(id text primary key,job_id text references jobs,internal_status text,stripe_status text,charge_amount_cents integer,actual_fee_cents integer,actual_net_cents integer,currency text,metadata jsonb);
    create table parts_receipts(id text primary key,job_id text references jobs,status text,content_hash text,data jsonb,deleted_at timestamptz,confirmed_at timestamptz,created_by text);`);
  await db.exec(await readFile(new URL('../migrations/2026-10-20_nestwise_outbox.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../migrations/2026-10-20_nestwise_review.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../migrations/2026-10-20_nestwise_cost_corrections.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../migrations/2026-10-20_nestwise_lifecycle.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../migrations/2026-10-28_nestwise_inventory_guard.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../migrations/2026-10-30_nestwise_customer_refunds.sql', import.meta.url), 'utf8'));
  return db;
}

test('PostgreSQL concurrent converters and senders never duplicate or leapfrog an order',{skip:!databaseURL},async()=>{
 const db=await fixture(),clients=[new pg.Client({connectionString:validatedDatabaseURL()}),new pg.Client({connectionString:validatedDatabaseURL()})];
 try{
  await db.exec(`insert into jobs(id) values('concurrent');update nestwise_integration.configuration set capture_enabled=true;
   insert into offline_payments(id,job_id,amount_cents,payment_date,status,method) values
    ('88000000-0000-4000-8000-000000000081','concurrent',100,'2026-10-19','succeeded','cash'),
    ('88000000-0000-4000-8000-000000000082','concurrent',200,'2026-10-20','succeeded','cash');`);
  await Promise.all(clients.map(c=>c.connect()));
  for(let round=0;round<2;round++)await Promise.all(clients.map(c=>c.query('select nestwise_integration.process_changes()')));
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.outbox')).rows[0].n,2);
  const claims=(await Promise.all(clients.map(c=>c.query('select * from nestwise_integration.claim_delivery()')))).flatMap(r=>r.rows);
  assert.equal(claims.length,1);assert.equal(claims[0].order_revision,1);
  const first=claims[0];
  await db.query('select nestwise_integration.finish_delivery($1,$2,202,$3,$4)',[first.id,first.lease_id,'acked','posted']);
  const next=(await Promise.all(clients.map(c=>c.query('select * from nestwise_integration.claim_delivery()')))).flatMap(r=>r.rows);
  assert.equal(next.length,1);assert.equal(next[0].order_revision,2);
  await db.exec(`insert into jobs(id) values('concurrent-cost');
   insert into parts_receipts(id,job_id,status,content_hash,data) values('concurrent-receipt','concurrent-cost','confirmed',repeat('a',64),'{"currency":"USD","expenseCents":1000}');
   select nestwise_integration.process_changes()`);
  const initial=(await db.query("select id from nestwise_integration.changes where job_id='concurrent-cost'")).rows[0];
  await db.query('select nestwise_integration.confirm_source($1,$2,$3,$4,$5)',['88000000-0000-4000-8000-000000000071',initial.id,'owner','2026-10-10','Synthetic concurrent original']);
  await db.exec(`update parts_receipts set data='{"currency":"USD","expenseCents":1200}' where id='concurrent-receipt';select nestwise_integration.process_changes()`);
  const changed=(await db.query("select id from nestwise_integration.changes where job_id='concurrent-cost' order by capture_revision desc limit 1")).rows[0];
  const confirmations=await Promise.allSettled(clients.map((client,i)=>client.query('select nestwise_integration.confirm_cost_correction($1,$2,$3,$4,$5)',[`88000000-0000-4000-8000-00000000007${i+2}`,changed.id,'owner','2026-10-10','Synthetic concurrent correction'])));
  assert.equal(confirmations.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(confirmations.filter(r=>r.status==='rejected').length,1);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.cost_corrections')).rows[0].n,1);
  assert.equal((await db.query("select count(*)::int n from nestwise_integration.outbox where job_id='concurrent-cost'")).rows[0].n,2);
  await db.exec("update jobs set status='complete' where id='concurrent-cost';select nestwise_integration.process_changes()");
  const lifecycle=(await db.query("select nestwise_integration.review_source('concurrent-cost') result")).rows[0].result.change;
  const completed=await Promise.allSettled(clients.map((client,i)=>client.query('select nestwise_integration.confirm_lifecycle($1,$2,$3,$4,$5)',[`88000000-0000-4000-8000-00000000007${i+4}`,lifecycle.id,'owner','finalize','Synthetic concurrent completion'])));
  assert.equal(completed.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(completed.filter(r=>r.status==='rejected').length,1);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.lifecycle_reviews')).rows[0].n,1);
 }finally{await Promise.all(clients.map(c=>c.end()));await db.close();}
});

test('Stripe and confirmed parts evidence is atomic, private and never invents payment dates',async()=>{
 const db=await fixture();try{
  await db.exec(`insert into jobs(id) values('evidence');update nestwise_integration.configuration set capture_enabled=true;
   insert into stripe_payment_attempts values('attempt','evidence','processing','processing',10000,null,null,'usd','{"private":"SECRET"}');
   insert into parts_receipts(id,job_id,status,data,created_by) values('receipt','evidence','draft','{"currency":"USD","expenseCents":3000,"supplier":"SECRET"}','SECRET');`);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.changes')).rows[0].n,0);
  await assert.rejects(db.transaction(async tx=>{await tx.exec("update parts_receipts set status='confirmed'");throw new Error('rollback');}));
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.changes')).rows[0].n,0);
  await db.exec("update stripe_payment_attempts set internal_status='recorded',stripe_status='succeeded',actual_fee_cents=300,actual_net_cents=9700;update parts_receipts set status='confirmed',confirmed_at=now()");
  const changes=(await db.query('select * from nestwise_integration.changes order by capture_revision')).rows;
  assert.equal(changes.length,2);assert.equal(changes[0].after_data.fee_cents,'300');assert.equal(changes[1].after_data.expense_cents,'3000');
  assert.equal(JSON.stringify(changes).includes('SECRET'),false);assert.equal(changes[0].after_data.paid_at,undefined);
  await db.exec("update parts_receipts set data=data||'{\"supplier\":\"OTHER SECRET\"}'::jsonb");
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.changes')).rows[0].n,2);
  await db.exec('select nestwise_integration.process_changes()');
  assert.equal((await db.query('select review_reason from nestwise_integration.order_streams')).rows[0].review_reason,'source_requires_review');
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.outbox')).rows[0].n,0);
 }finally{await db.close();}
});

test('new payment on an existing financial order cannot bypass historical baseline review',async()=>{
 const db=await fixture();try{
  await db.exec(`insert into jobs(id,payments) values('historic','[{"id":"older","amount":100}]');
   insert into jobs(id) values('other');update nestwise_integration.configuration set capture_enabled=true;
   insert into offline_payments(id,job_id,amount_cents,payment_date,status,method)
    values('88000000-0000-4000-8000-000000000099','historic',1000,'2026-10-20','succeeded','cash');`);
  assert.equal((await db.query("select review_reason from nestwise_integration.order_streams where job_id='historic'")).rows[0].review_reason,'historical_baseline_required');
  await db.exec('select nestwise_integration.process_changes()');
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.outbox')).rows[0].n,0);
  await assert.rejects(db.exec("update offline_payments set job_id='other'"),/source_job_immutable/);
 }finally{await db.close();}
});

test('capture defaults off, rolls back with payment and excludes customer details', async () => {
  const db = await fixture();
  try {
    await db.exec(`insert into jobs(id) values('one');`);
    assert.equal((await db.query('select * from nestwise_integration.changes')).rows.length, 0);
    await db.exec('update nestwise_integration.configuration set capture_enabled=true');
    await assert.rejects(db.transaction(async tx => {
      await tx.exec(`update jobs set payments='[{"id":"p1","amount":10,"customerName":"PRIVATE"}]' where id='one'`);
      throw new Error('rollback');
    }));
    assert.equal((await db.query('select * from nestwise_integration.changes')).rows.length, 0);
    await db.exec(`update jobs set payments='[{"id":"p1","amount":10,"customerName":"PRIVATE"}]' where id='one'`);
    const changes = (await db.query('select * from nestwise_integration.changes')).rows;
    assert.equal(changes.length, 1);
    assert.equal(JSON.stringify(changes).includes('PRIVATE'), false);
    await db.exec(`update jobs set payments='[{"id":"p1","amount":10,"customerName":"CHANGED"}]' where id='one'`);
    assert.equal((await db.query('select * from nestwise_integration.changes')).rows.length, 1);
    await assert.rejects(db.exec('delete from nestwise_integration.changes'), /immutable/);
  } finally { await db.close(); }
});

test('offline capture preserves actual payment date and void evidence without interpreting it as a refund', async () => {
  const db=await fixture();
  try {
    await db.exec(`insert into jobs(id) values('offline');update nestwise_integration.configuration set capture_enabled=true;
      insert into offline_payments(id,job_id,amount_cents,payment_date,status,method,note)
        values('88000000-0000-4000-8000-000000000001','offline',12345,'2026-09-01','succeeded','cash','PRIVATE');`);
    let changes=(await db.query("select * from nestwise_integration.changes where source_kind='offline_payment' order by capture_revision")).rows;
    assert.equal(changes[0].after_data.payment_date,'2026-09-01');
    assert.equal(changes[0].after_data.amount_cents,'12345');
    assert.equal(JSON.stringify(changes).includes('PRIVATE'),false);
    await db.exec(`update offline_payments set note='OTHER PRIVATE'`);
    assert.equal((await db.query('select * from nestwise_integration.changes')).rows.length,1);
    await db.exec(`update offline_payments set status='voided',voided_at=now()`);
    changes=(await db.query('select * from nestwise_integration.changes order by capture_revision')).rows;
    assert.equal(changes[1].before_data.status,'succeeded');assert.equal(changes[1].after_data.status,'voided');
    assert.equal((await db.query('select * from nestwise_integration.outbox')).rows.length,0,'Capture must not invent a refund event');
  } finally { await db.close(); }
});

test('leases preserve ordering, reject stale ACKs and retain immutable retry bodies', async () => {
  const db = await fixture();
  try {
    await db.exec(`update nestwise_integration.configuration set capture_enabled=true;
      insert into jobs(id,status) values('one','completed');
      insert into nestwise_integration.outbox(id,job_id,order_revision,change_id,body,body_hash)
      select gen_random_uuid(),'one',n,c.id,'{"revision":'||n||'}',encode(sha256(convert_to('{"revision":'||n||'}','UTF8')),'hex')
      from nestwise_integration.changes c cross join generate_series(1,2) n;`);
    const first = (await db.query('select * from nestwise_integration.claim_delivery()')).rows;
    assert.equal(first.length, 1);
    assert.equal(first[0].order_revision, 1);
    assert.equal((await db.query('select * from nestwise_integration.claim_delivery()')).rows.length, 0);
    await db.exec(`update nestwise_integration.outbox set lease_until=now()-interval '1 second' where order_revision=1`);
    const retry = (await db.query('select * from nestwise_integration.claim_delivery()')).rows[0];
    assert.equal(retry.body, first[0].body);
    assert.notEqual(retry.lease_id, first[0].lease_id);
    const finish = async (lease, http, outcome, receiver) => (await db.query(
      'select nestwise_integration.finish_delivery($1,$2,$3,$4,$5) as ok', [retry.id,lease,http,outcome,receiver])).rows[0].ok;
    assert.equal(await finish(first[0].lease_id,202,'acked','posted'), false);
    await assert.rejects(finish(retry.lease_id,null,'acked','posted'), /invalid_ack/);
    assert.equal(await finish(retry.lease_id,202,'acked','waiting'), true);
    assert.equal((await db.query('select * from nestwise_integration.claim_delivery()')).rows[0].order_revision, 2);
    await assert.rejects(db.exec(`update nestwise_integration.outbox set body='changed'`), /immutable/);
    await db.exec(`update nestwise_integration.outbox set attempts=12,lease_until=now()-interval '1 second' where order_revision=2`);
    assert.equal((await db.query('select * from nestwise_integration.claim_delivery()')).rows.length, 0);
    assert.equal((await db.query('select status from nestwise_integration.outbox where order_revision=2')).rows[0].status, 'dlq');
    assert.equal((await db.query("select count(*)::int as n from nestwise_integration.delivery_attempts where outcome='lease_exhausted'")).rows[0].n, 1);
  } finally { await db.close(); }
});

test('source payment converts once, JSON materialization does not double revenue, corrections stop delivery', async () => {
  const db=await fixture();
  try {
    await db.exec(`update nestwise_integration.configuration set capture_enabled=true;
      insert into jobs(id) values('cash-job');
      insert into offline_payments(id,job_id,amount_cents,payment_date,status,method)
        values('88000000-0000-4000-8000-000000000001','cash-job',12345,'2026-09-01','succeeded','cash');
      update jobs set payments='[{"id":"88000000-0000-4000-8000-000000000001","source":"offline","status":"succeeded","amount":123.45}]',paid=true where id='cash-job';`);
    for(let i=0;i<4;i++)await db.query('select nestwise_integration.process_changes()');
    const events=(await db.query('select * from nestwise_integration.outbox')).rows;
    assert.equal(events.length,1);
    const event=JSON.parse(events[0].body);
    assert.equal(event.source_event_id,events[0].id);assert.equal(event.amount_cents,12345);
    assert.equal(event.type,'job.payment_recorded');assert.equal(event.paid_at,'2026-09-01T00:00:00.000Z');
    assert.equal(event.order_revision,1);
    assert.equal((await db.query('select processed_capture_revision from nestwise_integration.order_streams')).rows[0].processed_capture_revision,2);
    await db.exec(`update offline_payments set status='voided',voided_at=now()`);
    await db.query('select nestwise_integration.process_changes()');
    assert.equal((await db.query('select review_reason from nestwise_integration.order_streams')).rows[0].review_reason,'offline_correction_requires_review');
    assert.equal((await db.query('select * from nestwise_integration.claim_delivery()')).rows.length,0);
    assert.equal((await db.query('select * from nestwise_integration.outbox')).rows.length,1);
  } finally { await db.close(); }
});

test('unknown payment amounts and historical baselines are held without blocking another order', async()=>{
  const db=await fixture();
  try {
    await db.exec(`insert into jobs(id,payments) values('old','[{"id":"legacy","amount":10}]');
      update nestwise_integration.configuration set capture_enabled=true;
      update jobs set paid=true where id='old';
      insert into jobs(id,payments) values('invalid','[{"id":"p","source":"offline","amount":"bad","status":"succeeded"}]');
      insert into jobs(id) values('valid');
      insert into offline_payments(id,job_id,amount_cents,payment_date,status,method)
        values('88000000-0000-4000-8000-000000000002','valid',100,'2026-09-02','succeeded','cash');`);
    await db.query('select nestwise_integration.process_changes()');
    const streams=(await db.query('select job_id,review_reason from nestwise_integration.order_streams order by job_id')).rows;
    assert.deepEqual(streams,[{job_id:'invalid',review_reason:'payment_source_requires_review'},{job_id:'old',review_reason:'historical_baseline_required'},{job_id:'valid',review_reason:null}]);
    assert.equal((await db.query('select job_id from nestwise_integration.outbox')).rows[0].job_id,'valid');
  } finally { await db.close(); }
});

test('inventory consumption cannot become a cash purchase through source review',async()=>{
 const db=await fixture();try{
  await db.exec(`alter table parts_receipts add column inventory_usage_id text;
   insert into jobs(id) values('stock-usage');
   update nestwise_integration.configuration set capture_enabled=true;
   insert into parts_receipts(id,job_id,status,content_hash,data,inventory_usage_id)
    values('stock','stock-usage','confirmed',repeat('a',64),'{"currency":"USD","expenseCents":3000}','usage-1');
   select nestwise_integration.process_changes();`);
  const change=(await db.query("select id,after_data from nestwise_integration.changes where source_kind='parts_receipt'")).rows[0];
  assert.equal(change.after_data.inventory_usage_id,'usage-1');
  await assert.rejects(db.query('select nestwise_integration.confirm_source($1,$2,$3,$4,$5)',
   ['88000000-0000-4000-8000-000000000099',change.id,'owner','2026-10-10','Synthetic stock consumption is not a purchase']),/inventory_usage_is_not_cash_purchase/);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.outbox')).rows[0].n,0);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.source_reviews')).rows[0].n,0);
  assert.equal((await db.query("select review_reason from nestwise_integration.order_streams where job_id='stock-usage'")).rows[0].review_reason,'source_requires_review');
 }finally{await db.close();}
});

test('legacy captures and cost corrections cannot hide inventory provenance',async()=>{
 const db=await fixture();try{
  await db.exec(`alter table parts_receipts add column inventory_usage_id text;
   insert into jobs(id) values('legacy-stock'),('corrected-stock');
   update nestwise_integration.configuration set capture_enabled=true;
   insert into parts_receipts(id,job_id,status,content_hash,data) values
    ('legacy','legacy-stock','confirmed',repeat('a',64),'{"currency":"USD","expenseCents":3000}'),
    ('corrected','corrected-stock','confirmed',repeat('b',64),'{"currency":"USD","expenseCents":2000}');
   select nestwise_integration.process_changes();`);
  const changes=(await db.query("select id,source_id from nestwise_integration.changes where source_kind='parts_receipt'")).rows;
  const legacy=changes.find(c=>c.source_id==='legacy'),corrected=changes.find(c=>c.source_id==='corrected');
  await db.exec("update nestwise_integration.configuration set capture_enabled=false;update parts_receipts set inventory_usage_id='old-usage' where id='legacy';update nestwise_integration.configuration set capture_enabled=true;");
  await assert.rejects(db.query('select nestwise_integration.confirm_source($1,$2,$3,$4,$5)',
   ['88000000-0000-4000-8000-000000000096',legacy.id,'owner','2026-10-10','Legacy capture without the provenance field']),/inventory_usage_is_not_cash_purchase/);
  await db.query('select nestwise_integration.confirm_source($1,$2,$3,$4,$5)',
   ['88000000-0000-4000-8000-000000000097',corrected.id,'owner','2026-10-10','Verified original synthetic payment']);
  await db.exec("update parts_receipts set inventory_usage_id='usage-2',data='{\"currency\":\"USD\",\"expenseCents\":2500}' where id='corrected';select nestwise_integration.process_changes();");
  const correction=(await db.query("select id from nestwise_integration.changes where source_id='corrected' order by capture_revision desc limit 1")).rows[0];
  await assert.rejects(db.query('select nestwise_integration.confirm_cost_correction($1,$2,$3,$4,$5)',
   ['88000000-0000-4000-8000-000000000098',correction.id,'owner','2026-10-10','Inventory change must not change the cash purchase']),/inventory_usage_is_not_cash_purchase/);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.outbox')).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.cost_corrections')).rows[0].n,0);
 }finally{await db.close();}
});

test('reviewed Stripe and parts sources retain evidence, ordered identities and retry safety',async()=>{
 const db=await fixture();try{
  await db.exec(`alter table stripe_payment_attempts add column stripe_payment_intent_id text;
   insert into jobs(id) values('review-stripe'),('review-parts');
   update nestwise_integration.configuration set capture_enabled=true;
   insert into stripe_payment_attempts(id,job_id,internal_status,stripe_status,charge_amount_cents,currency,stripe_payment_intent_id)
     values('attempt','review-stripe','processing','processing',10000,'usd','pi_test123');
   update stripe_payment_attempts set internal_status='recorded',stripe_status='succeeded',actual_fee_cents=300,actual_net_cents=9700;
   insert into parts_receipts(id,job_id,status,content_hash,data) values('receipt','review-parts','confirmed',repeat('a',64),'{"currency":"USD","expenseCents":3000}');
   select nestwise_integration.process_changes();`);
  const changes=(await db.query('select * from nestwise_integration.changes order by job_id')).rows;
  const stripe=changes.find(c=>c.source_kind==='stripe_attempt'),parts=changes.find(c=>c.source_kind==='parts_receipt');
  const args=['88000000-0000-4000-8000-000000000091',stripe.id,'owner','2026-10-10','Verified synthetic charge and fee payment'];
  const confirm=a=>db.query('select nestwise_integration.confirm_source($1,$2,$3,$4,$5)',a);
  await assert.rejects(confirm([...args.slice(0,3),null,args[4]]),/invalid_source_review/);
  await confirm(args);await confirm(args);
  await assert.rejects(confirm([...args.slice(0,3),'2026-10-11',args[4]]),/review_conflict/);
  const events=(await db.query("select body::jsonb as body from nestwise_integration.outbox where job_id='review-stripe' order by order_revision")).rows.map(r=>r.body);
  assert.deepEqual(events.map(e=>[e.type,e.amount_cents,e.order_revision]),[['job.payment_recorded',10000,1],['job.processor_fee_recorded',300,2]]);
  assert.ok(events.every(e=>e.paid_at==='2026-10-10T00:00:00.000Z'));
  assert.equal(JSON.stringify(events).includes(args[4]),false,'Operator evidence stays in CRM, not receiver payload');
  await db.exec(`update jobs set payments='[{"id":"materialized","source":"stripe_terminal","paymentIntentId":"pi_test123","amount":100,"status":"succeeded"}]' where id='review-stripe';select nestwise_integration.process_changes();`);
  assert.equal((await db.query("select review_reason from nestwise_integration.order_streams where job_id='review-stripe'")).rows[0].review_reason,null);
  assert.equal((await db.query("select count(*)::int n from nestwise_integration.outbox where job_id='review-stripe'")).rows[0].n,2);
  await confirm(['88000000-0000-4000-8000-000000000092',parts.id,'owner','2026-10-09','Verified synthetic parts purchase payment']);
  const part=(await db.query("select body::jsonb as body from nestwise_integration.outbox where job_id='review-parts'")).rows[0].body;
  assert.equal(part.type,'job.part_cost_recorded');assert.equal(part.settlement,'paid');assert.equal(part.amount_cents,3000);
  const review=(await db.query("select nestwise_integration.review_source('review-parts') as result")).rows[0].result;
  assert.equal(review.reviews.length,1);assert.equal(review.reviews[0].paid_on,'2026-10-09');
  await assert.rejects(db.exec('delete from nestwise_integration.source_reviews'),/immutable_nestwise_history/);
  await db.exec("update parts_receipts set data='{\"currency\":\"USD\",\"expenseCents\":4000}';select nestwise_integration.process_changes()");
  const correction=(await db.query("select id from nestwise_integration.changes where source_kind='parts_receipt' order by capture_revision desc limit 1")).rows[0];
  await assert.rejects(confirm(['88000000-0000-4000-8000-000000000093',correction.id,'owner','2026-10-09','Must not invent a correction']),/unsupported_source_review/);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.source_reviews')).rows[0].n,2);
  const correctionArgs=['88000000-0000-4000-8000-000000000093',correction.id,'owner','2026-10-09','Correcting an entry error against the same paid receipt'];
  const correct=a=>db.query('select nestwise_integration.confirm_cost_correction($1,$2,$3,$4,$5)',a);
  await assert.rejects(correct([...correctionArgs.slice(0,3),'2026-10-10',correctionArgs[4]]),/unsupported_source_review/);
  await correct(correctionArgs);await correct(correctionArgs);
  await assert.rejects(correct([...correctionArgs.slice(0,4),'Changed evidence reference']),/review_conflict/);
  const costEvents=(await db.query("select body::jsonb body from nestwise_integration.outbox where job_id='review-parts' order by order_revision")).rows.map(r=>r.body);
  assert.equal(costEvents.length,2);assert.equal(costEvents[1].type,'job.cost_corrected');
  assert.equal(costEvents[1].amount_cents,4000);assert.equal(costEvents[1].reference_event_id,costEvents[0].source_event_id);
  assert.equal(costEvents[1].paid_at,costEvents[0].paid_at);
  await db.exec("update parts_receipts set data='{\"currency\":\"USD\",\"expenseCents\":0}';select nestwise_integration.process_changes()");
  const zero=(await db.query("select id from nestwise_integration.changes where source_kind='parts_receipt' order by capture_revision desc limit 1")).rows[0];
  await correct(['88000000-0000-4000-8000-000000000094',zero.id,'owner','2026-10-09','Correcting erroneous original amount to zero']);
  const last=(await db.query("select body::jsonb body from nestwise_integration.outbox where job_id='review-parts' order by order_revision desc limit 1")).rows[0].body;
  assert.equal(last.amount_cents,0);assert.equal(last.reference_event_id,costEvents[1].source_event_id);
  assert.equal((await db.query("select nestwise_integration.review_source('review-parts') result")).rows[0].result.corrections.length,2);
  await assert.rejects(db.exec('delete from nestwise_integration.cost_corrections'),/immutable_nestwise_history/);
  await db.exec("update parts_receipts set content_hash=repeat('b',64),data='{\"currency\":\"USD\",\"expenseCents\":2000}';select nestwise_integration.process_changes()");
  const changed=(await db.query("select id from nestwise_integration.changes where source_kind='parts_receipt' order by capture_revision desc limit 1")).rows[0];
  await assert.rejects(correct(['88000000-0000-4000-8000-000000000095',changed.id,'owner','2026-10-09','Different original must remain held']),/unsupported_source_review/);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.cost_corrections')).rows[0].n,2);
 }finally{await db.close();}
});

test('lifecycle review binds exact status transitions and refuses monetary cancellation or mixed payment edits',async()=>{
 const db=await fixture();try{
  await db.exec(`insert into jobs(id) values('lifecycle'),('empty'),('mixed');update nestwise_integration.configuration set capture_enabled=true;
   insert into offline_payments(id,job_id,amount_cents,payment_date,status,method) values('88000000-0000-4000-8000-000000000061','lifecycle',1000,'2026-10-10','succeeded','cash');select nestwise_integration.process_changes();
   update jobs set status='complete' where id='lifecycle';select nestwise_integration.process_changes()`);
  const next=async job=>(await db.query('select nestwise_integration.review_source($1) result',[job])).rows[0].result.change.id;
  const confirm=args=>db.query('select nestwise_integration.confirm_lifecycle($1,$2,$3,$4,$5)',args);
  const id=await next('lifecycle'),args=['88000000-0000-4000-8000-000000000062',id,'owner','finalize','Reviewed all synthetic financial facts'];
  await confirm(args);await confirm(args);
  await assert.rejects(confirm([...args.slice(0,3),'void',args[4]]),/review_conflict/);
  const final=(await db.query("select body::jsonb body from nestwise_integration.outbox where job_id='lifecycle' order by order_revision desc limit 1")).rows[0].body;
  assert.equal(final.type,'job.financials_finalized');assert.equal(final.paid_at,null);
  assert.deepEqual(final.totals,{payments_cents:1000,refunds_cents:0,parts_net_cents:0,fees_net_cents:0});
  await db.exec("update jobs set status='new' where id='lifecycle';select nestwise_integration.process_changes()");
  await confirm(['88000000-0000-4000-8000-000000000063',await next('lifecycle'),'owner','reopen','Reviewed reopening of synthetic order']);
  await db.exec("update jobs set status='canceled' where id in ('lifecycle','empty');select nestwise_integration.process_changes()");
  await assert.rejects(confirm(['88000000-0000-4000-8000-000000000064',await next('lifecycle'),'owner','void','Cancellation cannot reverse a payment']),/unsupported_source_review/);
  await confirm(['88000000-0000-4000-8000-000000000065',await next('empty'),'owner','void','Verified empty synthetic cancellation']);
  await db.exec(`update jobs set status='complete',payments='[{"id":"unknown","amount":50}]' where id='mixed';select nestwise_integration.process_changes()`);
  await assert.rejects(confirm(['88000000-0000-4000-8000-000000000066',await next('mixed'),'owner','finalize','Mixed changes must remain held']),/review_conflict/);
  await assert.rejects(db.exec('delete from nestwise_integration.lifecycle_reviews'),/immutable_nestwise_history/);
 }finally{await db.close();}
});

test('cash history imports paid October facts once, excludes stock/voids and preserves source records',async()=>{
 const db=await fixture();
 try{
  await db.exec(await readFile(new URL('../migrations/2026-10-28_nestwise_history_import.sql',import.meta.url),'utf8'));
  await db.exec(`insert into jobs(id,payments) values('history','[{"source":"offline","status":"succeeded","id":"88000000-0000-4000-8000-000000000091","amount":"12.34"}]');
   insert into offline_payments(id,job_id,amount_cents,payment_date,status) values
    ('88000000-0000-4000-8000-000000000091','history',1234,'2026-10-01','succeeded'),
    ('88000000-0000-4000-8000-000000000092','history',999,'2026-10-02','voided'),
    ('88000000-0000-4000-8000-000000000093','history',999,'2026-11-01','succeeded');
   alter table parts_receipts add column inventory_usage_id uuid;
   insert into parts_receipts(id,job_id,status,content_hash,data,inventory_usage_id) values
    ('cash','history','confirmed',repeat('a',64),'{"currency":"USD","expenseCents":500,"date":"2026-10-02"}',null),
    ('stock','history','confirmed',repeat('b',64),'{"currency":"USD","expenseCents":800,"date":"2026-10-03"}','88000000-0000-4000-8000-000000000094');
   update nestwise_integration.configuration set capture_enabled=true`);
  const snapshot=await db.query("select encode(sha256(convert_to(nestwise_integration.cash_history_rows('2026-10-01','2026-11-01')::text,'UTF8')),'hex') hash");
  const args=['88000000-0000-4000-8000-000000000095','2026-10-01','2026-11-01',snapshot.rows[0].hash,'owner','Owner confirmed receipts paid on receipt date'];
  const call=()=>db.query('select nestwise_integration.import_cash_history($1,$2,$3,$4,$5,$6) result',args);
  assert.deepEqual((await call()).rows[0].result,{inserted:2,skipped:0,replayed:false});
  assert.deepEqual((await call()).rows[0].result,{inserted:2,skipped:0,replayed:true});
  args[0]='88000000-0000-4000-8000-000000000096';
  assert.deepEqual((await call()).rows[0].result,{inserted:0,skipped:2,replayed:false});
  const events=(await db.query('select body::jsonb b from nestwise_integration.outbox order by order_revision')).rows.map(x=>x.b);
  assert.equal(events[0].amount_cents,1234);assert.equal(events[0].paid_at,'2026-10-01T00:00:00.000Z');
  assert.equal(events[1].amount_cents,500);assert.equal(events[1].settlement,'paid');
  assert.equal((await db.query('select count(*)::int n from offline_payments')).rows[0].n,3);
  assert.equal((await db.query('select nestwise_integration.process_changes() n')).rows[0].n,0);
  args[0]='88000000-0000-4000-8000-000000000097';args[3]='a'.repeat(64);
  await assert.rejects(call,/history_snapshot_changed/);
  await assert.rejects(db.exec('delete from nestwise_integration.history_imports'),/immutable_nestwise_history/);
 }finally{await db.close();}
});

test('cash history fails closed for changed materialization and unprocessed live capture',async()=>{
 const db=await fixture();
 try{
  await db.exec(await readFile(new URL('../migrations/2026-10-28_nestwise_history_import.sql',import.meta.url),'utf8'));
  await db.exec(`insert into jobs(id) values('pending');update nestwise_integration.configuration set capture_enabled=true;
   insert into offline_payments(id,job_id,amount_cents,payment_date,status) values('88000000-0000-4000-8000-000000000098','pending',100,'2026-10-20','succeeded')`);
  const run=()=>db.query(`select nestwise_integration.import_cash_history('88000000-0000-4000-8000-000000000099','2026-10-01','2026-11-01',
   encode(sha256(convert_to(nestwise_integration.cash_history_rows('2026-10-01','2026-11-01')::text,'UTF8')),'hex'),'owner','Owner approved October payment history')`);
  await assert.rejects(run,/invalid_historical_source/);
  await db.exec(`update jobs set payments='[{"source":"offline","status":"succeeded","id":"88000000-0000-4000-8000-000000000098","amount":"1.00"}]' where id='pending'`);
  await assert.rejects(run,/historical_order_has_pending_review/);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.outbox')).rows[0].n,0);
 }finally{await db.close();}
});

async function prepareVoidedRefund(db) {
 const payment='88000000-0000-4000-8000-000000000061';
 await db.exec(`insert into jobs(id) values('refund-proof');update nestwise_integration.configuration set capture_enabled=true;
 insert into offline_payments(id,job_id,amount_cents,payment_date,status,method) values
 ('${payment}','refund-proof',16500,'2026-10-28','succeeded','debit_offline');select nestwise_integration.process_changes();
 update jobs set payments='[{"id":"${payment}","amount":165,"source":"offline","status":"succeeded"}]' where id='refund-proof';
 select nestwise_integration.process_changes();`);
 const original=(await db.query("select * from nestwise_integration.claim_delivery()")).rows.find(e=>e.job_id==='refund-proof');
 await db.query("select nestwise_integration.finish_delivery($1,$2,202,'acked','posted')",[original.id,original.lease_id]);
 await db.exec(`update offline_payments set status='voided',voided_at='2026-10-29T19:00:00Z' where id='${payment}';
 update jobs set payments=jsonb_set(jsonb_set(payments,'{0,status}','"voided"'),'{0,voidedAt}','"2026-10-29T19:00:00Z"') where id='refund-proof';
 select nestwise_integration.process_changes();`);
 const change=(await db.query("select id from nestwise_integration.changes where job_id='refund-proof' and source_kind='offline_payment' and before_data<>'{}'::jsonb")).rows[0];
 return {payment,original,change,args:['88000000-0000-4000-8000-000000000062',change.id,'owner','2026-10-29','Owner verified full actual offline refund']};
}

test('PostgreSQL concurrent full refund confirmations create one event',{skip:!databaseURL},async()=>{
 const db=await fixture(),clients=[new pg.Client({connectionString:validatedDatabaseURL()}),new pg.Client({connectionString:validatedDatabaseURL()})];
 try{
  const {args}=await prepareVoidedRefund(db);await Promise.all(clients.map(c=>c.connect()));
  const results=await Promise.allSettled(clients.map((client,index)=>client.query(
   'select nestwise_integration.confirm_customer_refund($1,$2,$3,$4,$5)',
   [`88000000-0000-4000-8000-00000000007${index}`,...args.slice(1)])));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.filter(r=>r.status==='rejected').length,1);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.customer_refunds')).rows[0].n,1);
  assert.equal((await db.query("select count(*)::int n from nestwise_integration.outbox where body::jsonb->>'type'='job.customer_refund_issued'")).rows[0].n,1);
 }finally{await Promise.all(clients.map(c=>c.end()));await db.close();}
});

test('void alone posts nothing; explicit refund is dated, linked, immutable and exactly once',async()=>{
 const db=await fixture();try{
  const {args,original,payment}=await prepareVoidedRefund(db);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.outbox')).rows[0].n,1);
  assert.equal((await db.query('select * from nestwise_integration.claim_delivery()')).rows.length,0);
  const confirm=(values=args)=>db.query('select nestwise_integration.confirm_customer_refund($1,$2,$3,$4,$5) id',values);
  await assert.rejects(confirm([...args.slice(0,3),'2026-10-27',args[4]]),/unsupported_customer_refund/);
  for(let i=0;i<2;i++)assert.equal((await confirm()).rows[0].id,args[0]);
  const event=(await db.query("select * from nestwise_integration.outbox where order_revision=2")).rows[0];
  const body=JSON.parse(event.body);
  assert.equal(body.type,'job.customer_refund_issued');assert.equal(body.amount_cents,16500);
  assert.equal(body.reference_event_id,original.id);assert.equal(body.paid_at,'2026-10-29T00:00:00.000Z');
  assert.equal(body.source_fact_id,'refund:offline:'+payment);
  assert.ok(!event.body.includes('Owner verified'));
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.customer_refunds')).rows[0].n,1);
  await assert.rejects(confirm([args[0],args[1],args[2],'2026-10-30',args[4]]),/refund_command_conflict/);
  await assert.rejects(confirm(['88000000-0000-4000-8000-000000000063',...args.slice(1)]),/unsupported_customer_refund/);
  await assert.rejects(db.exec('delete from nestwise_integration.customer_refunds'),/immutable_nestwise_history/);
  // Exact job projection drains without another financial event or stuck order.
  await db.exec('select nestwise_integration.process_changes();select nestwise_integration.process_changes()');
  const stream=(await db.query("select * from nestwise_integration.order_streams where job_id='refund-proof'")).rows[0];
  assert.equal(stream.review_reason,null);assert.equal(stream.processed_capture_revision,stream.captured_revision);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.outbox')).rows[0].n,2);
  assert.equal((await db.query('select * from nestwise_integration.claim_delivery()')).rows[0].id,event.id);
  await db.exec("update jobs set status='complete' where id='refund-proof';select nestwise_integration.process_changes()");
  const complete=(await db.query("select nestwise_integration.review_source('refund-proof') result")).rows[0].result.change;
  await db.query('select nestwise_integration.confirm_lifecycle($1,$2,$3,$4,$5)',
   ['88000000-0000-4000-8000-000000000064',complete.id,'owner','finalize','Synthetic refunded order completion']);
  const finalized=JSON.parse((await db.query("select body from nestwise_integration.outbox where order_revision=3")).rows[0].body);
  assert.deepEqual(finalized.totals,{payments_cents:16500,refunds_cents:16500,parts_net_cents:0,fees_net_cents:0});

 }finally{await db.close();}
});

test('refund review rejects changed source, unposted payment and unrelated job changes',async()=>{
 const db=await fixture();try{
  const {args,original,payment}=await prepareVoidedRefund(db);
  const confirm=()=>db.query('select nestwise_integration.confirm_customer_refund($1,$2,$3,$4,$5)',args);
  await db.query("update nestwise_integration.outbox set receiver_status='needs_review' where id=$1",[original.id]);
  await assert.rejects(confirm,/unsupported_customer_refund/);
  await db.query("update nestwise_integration.outbox set receiver_status='posted' where id=$1",[original.id]);
  await db.query('update offline_payments set amount_cents=16400 where id=$1',[payment]);
  await assert.rejects(confirm,/unsupported_customer_refund/);
  await db.query('update offline_payments set amount_cents=16500 where id=$1',[payment]);
  await confirm();
  // Alter captured job evidence only in this disposable fixture by making a
  // separate real mutation after the exact projection. It must remain held.
  await db.exec(`update jobs set payments=jsonb_set(payments,'{0,amount}','166') where id='refund-proof';
   select nestwise_integration.process_changes();select nestwise_integration.process_changes()`);
  assert.ok((await db.query("select review_reason from nestwise_integration.order_streams where job_id='refund-proof'")).rows[0].review_reason);
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.outbox')).rows[0].n,2);
 }finally{await db.close();}
});

test('status counts captured facts not yet processed separately from the delivery queue',async()=>{
 const db=await fixture();try{
  const migration=await readFile(new URL('../migrations/2026-11-29_nestwise_sync_backlog.sql',import.meta.url),'utf8');
  await db.exec(migration);await db.exec(migration);
  const status=async()=> (await db.query("select nestwise_integration.sync_status('zz') as result")).rows[0].result;
  await db.exec("insert into jobs(id) values('queue');update nestwise_integration.configuration set capture_enabled=true; insert into offline_payments(id,job_id,amount_cents,payment_date,status,method) values('88000000-0000-4000-8000-000000000090','queue',100,'2026-11-28','succeeded','cash')");
  let value=await status();
  assert.equal(value.unprocessed,1);assert.equal(value.pending,0);assert.deepEqual(value.orders,[]);
  await db.exec('select nestwise_integration.process_changes()');
  value=await status();
  assert.equal(value.unprocessed,0);assert.equal(value.pending,1);
 }finally{await db.close();}
});


test('erroneous check is reversed once, acknowledged, and followed by exact replacement receipts',async()=>{
 const db=await fixture();
 try{
  for(const name of ['2026-11-04_nestwise_income_policy.sql','2026-11-05_nestwise_received_payments.sql','2026-11-29_nestwise_unpaid_cancellation.sql','2026-11-29_nestwise_recorded_payment_reversal.sql'])
   await db.exec(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const ids=['a8000000-0000-4000-8000-000000000001','a8000000-0000-4000-8000-000000000002','a8000000-0000-4000-8000-000000000003'];
  const step=async (n=10)=>{for(let i=0;i<n;i++)await db.query('select nestwise_integration.process_changes(20)');};
  const claim=async()=>(await db.query('select * from nestwise_integration.claim_delivery(20)')).rows;
  const ack=async e=>db.query("select nestwise_integration.finish_delivery($1,$2,202,'acked','posted')",[e.id,e.lease_id]);
  await db.exec("insert into jobs(id) values('check-reversal');update nestwise_integration.configuration set capture_enabled=true,done_or_parts_enabled=true");
  const rows=[{id:ids[0],source:'offline',status:'succeeded',amount:'430.00'}];
  const save=()=>db.query("update jobs set payments=$1::jsonb where id='check-reversal'",[JSON.stringify(rows)]);
  const pay=(id,amount,day)=>db.query("insert into offline_payments(id,job_id,amount_cents,payment_date,status,method) values($1,'check-reversal',$2,$3,'succeeded','check')",[id,amount,day]);
  await pay(ids[0],43000,'2026-10-27');await save();await step();
  const original=(await claim())[0];await ack(original);
  const voidedAt='2026-10-27T14:00:00.000Z';
  await db.query("update offline_payments set status='voided',voided_at=$2,void_reason='Wrong payment' where id=$1",[ids[0],voidedAt]);
  rows[0]={...rows[0],status:'voided',voidedAt};await save();await step();
  const c=(await db.query("select id from nestwise_integration.changes where job_id='check-reversal' and source_kind='offline_payment' and after_data->>'status'='voided'")).rows[0].id;
  const command='a8000000-0000-4000-8000-000000000004';
  const reverse=()=>db.query("select nestwise_integration.confirm_payment_entry_reversal($1,$2,'owner','Original check was entered in error') id",[command,c]);
  for(let i=0;i<2;i++)assert.equal((await reverse()).rows[0].id,command);
  await step();
  assert.equal((await db.query("select processed_capture_revision as rev from nestwise_integration.order_streams where job_id='check-reversal'")).rows[0].rev,3);
  const reversal=(await claim())[0];await ack(reversal);
  const body=JSON.parse(reversal.body);
  assert.equal(body.type,'job.payment_entry_reversed');assert.equal(body.reference_event_id,original.id);
  assert.equal(body.amount_cents,43000);assert.equal(body.paid_at,'2026-10-27T00:00:00.000Z');
  for(const [i,amount,day] of [[1,27000,'2026-10-28'],[2,16000,'2026-10-29']]){
   await pay(ids[i],amount,day);rows.push({id:ids[i],source:'offline',status:'succeeded',amount:String(amount/100)});await save();
  }
  await db.exec("update jobs set status='complete' where id='check-reversal'");
  await step();
  const events=(await db.query("select body from nestwise_integration.outbox where job_id='check-reversal' order by order_revision")).rows.map(e=>JSON.parse(e.body));
  assert.deepEqual(events.map(e=>[e.type,e.amount_cents]),[['job.payment_recorded',43000],['job.payment_entry_reversed',43000],['job.payment_recorded',27000],['job.payment_recorded',16000],['job.financials_finalized',undefined]]);
  assert.deepEqual(events.at(-1).totals,{payments_cents:43000,refunds_cents:0,fees_net_cents:0,parts_net_cents:0});
 }finally{await db.close();}
});

test('Zelle entry-error attestation reverses once; an actual refund remains a distinct review', async()=>{
 const db=await fixture();
 try{
  for(const name of ['2026-11-04_nestwise_income_policy.sql','2026-11-05_nestwise_received_payments.sql','2026-11-29_nestwise_unpaid_cancellation.sql','2026-11-29_nestwise_recorded_payment_reversal.sql','2026-12-04_nestwise_attested_entry_errors.sql'])
   await db.exec(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));
  const step=async(n=6)=>{for(let i=0;i<n;i++)await db.query('select nestwise_integration.process_changes(20)')};
  const claim=async job=>(await db.query('select * from nestwise_integration.claim_delivery(20)')).rows.find(r=>JSON.parse(r.body).source_order_id===job);
  const ack=e=>db.query("select nestwise_integration.finish_delivery($1,$2,202,'acked','posted')",[e.id,e.lease_id]);
  const events=async job=>(await db.query('select body from nestwise_integration.outbox where job_id=$1 order by order_revision',[job])).rows.map(x=>JSON.parse(x.body));
  await db.exec("update nestwise_integration.configuration set capture_enabled=true,done_or_parts_enabled=true; alter table parts_receipts add column inventory_usage_id uuid");
  const entries=[
   ['zelle-auto','85000000-0000-4000-8000-000000000001','entry_error'],
   ['zelle-refund','85000000-0000-4000-8000-000000000002','returned'],
   ['zelle-old','85000000-0000-4000-8000-000000000003',null]
  ];
  const original=new Map();
  for(const [job,id,disposition] of entries){
   await db.query('insert into jobs(id) values($1)',[job]);
   await db.query("insert into offline_payments(id,job_id,amount_cents,payment_date,status,method) values($1,$2,8900,'2026-12-03','succeeded','zelle')",[id,job]);
   await db.query('update jobs set payments=$2::jsonb,paid=true where id=$1',[job,JSON.stringify([{id,source:'offline',status:'succeeded',amount:89}])]);
   await step();
   const event=await claim(job); original.set(job,event); await ack(event);
   await db.query("update offline_payments set status='voided',voided_at='2026-12-03T18:15:19.688Z',void_reason='Mistake',voided_by='owner',void_disposition=$2 where id=$1",[id,disposition]);
   await db.query('update jobs set payments=$2::jsonb,paid=false where id=$1',[job,JSON.stringify([{id,source:'offline',status:'voided',amount:89,voidedAt:'2026-12-03T18:15:19.688Z'}])]);
   await step();
   assert.deepEqual((await events(job)).map(x=>x.type),disposition==='entry_error'?['job.payment_recorded','job.payment_entry_reversed']:['job.payment_recorded']);
   if(disposition==='entry_error'){
    const reversal=await claim(job);assert.equal(JSON.parse(reversal.body).reference_event_id,event.id);await ack(reversal);await step();
   }
  }
  const oldChange=(await db.query("select id from nestwise_integration.changes where job_id='zelle-old' and source_kind='offline_payment' and after_data->>'status'='voided'")).rows[0].id;
  const manual='85000000-0000-4000-8000-000000000004';
  for(let i=0;i<2;i++)await db.query("select nestwise_integration.confirm_payment_entry_reversal($1,$2,'owner','Owner verified wrong order, no transfer was received')",[manual,oldChange]);
  assert.deepEqual((await events('zelle-old')).map(x=>x.type),['job.payment_recorded','job.payment_entry_reversed']);
  await ack(await claim('zelle-old'));
  const realChange=(await db.query("select id from nestwise_integration.changes where job_id='zelle-refund' and source_kind='offline_payment' and after_data->>'status'='voided'")).rows[0].id;
  await assert.rejects(db.query("select nestwise_integration.confirm_payment_entry_reversal($1,$2,'owner','This is a conflicting test attestation')",['85000000-0000-4000-8000-000000000005',realChange]),/unsupported_payment_entry_reversal/);
  const old=entries[0][1],replacement='85000000-0000-4000-8000-000000000006';
  await db.query("insert into offline_payments(id,job_id,amount_cents,payment_date,status,method) values($1,'zelle-auto',43500,'2026-12-03','succeeded','zelle')",[replacement]);
  await db.query("update jobs set payments=$1::jsonb,paid=true where id='zelle-auto'",[JSON.stringify([{id:old,source:'offline',status:'voided',amount:89,voidedAt:'2026-12-03T18:15:19.688Z'},{id:replacement,source:'offline',status:'succeeded',amount:435}])]);
  await db.exec("update jobs set status='complete' where id='zelle-auto'");
  await db.exec(`insert into parts_receipts(id,job_id,status,content_hash,data,inventory_usage_id)
   values('stock-pump','zelle-auto','confirmed',repeat('f',64),'{"currency":"USD","expenseCents":2139,"totalCents":2139,"date":"2026-12-04"}','85000000-0000-4000-8000-000000000007')`);
  await step(14);
  const final=await events('zelle-auto');
  assert.deepEqual(final.map(x=>[x.type,x.amount_cents]),[['job.payment_recorded',8900],['job.payment_entry_reversed',8900],['job.payment_recorded',43500],['job.financials_finalized',undefined]]);
  assert.equal(final.at(-1).totals.payments_cents,43500);
  assert.equal(final.at(-1).totals.parts_net_cents,0);
  assert.equal((await db.query("select review_reason,captured_revision=processed_capture_revision as complete from nestwise_integration.order_streams where job_id='zelle-auto'")).rows[0].complete,true);
  const queuedOriginal='85000000-0000-4000-8000-000000000008';
  await db.query("insert into jobs(id) values('zelle-unacked')");
  await db.query("insert into offline_payments(id,job_id,amount_cents,payment_date,status,method) values($1,'zelle-unacked',8900,'2026-12-03','succeeded','zelle')",[queuedOriginal]);
  await db.query("update jobs set payments=$1::jsonb,paid=true where id='zelle-unacked'",[JSON.stringify([{id:queuedOriginal,source:'offline',status:'succeeded',amount:89}])]);
  await step();
  await db.query("update offline_payments set status='voided',voided_at='2026-12-03T18:15:19.688Z',void_reason='Wrong order',voided_by='owner',void_disposition='entry_error' where id=$1",[queuedOriginal]);
  await db.query("update jobs set payments=$1::jsonb,paid=false where id='zelle-unacked'",[JSON.stringify([{id:queuedOriginal,source:'offline',status:'voided',amount:89,voidedAt:'2026-12-03T18:15:19.688Z'}])]);
  await step();
  assert.deepEqual((await events('zelle-unacked')).map(x=>x.type),['job.payment_recorded','job.payment_entry_reversed']);
  const firstQueued=await claim('zelle-unacked');assert.equal(JSON.parse(firstQueued.body).type,'job.payment_recorded');
  await ack(firstQueued);
  const secondQueued=await claim('zelle-unacked');assert.equal(JSON.parse(secondQueued.body).type,'job.payment_entry_reversed');await ack(secondQueued);
  await step();
  assert.equal((await db.query("select captured_revision=processed_capture_revision as complete from nestwise_integration.order_streams where job_id='zelle-unacked'")).rows[0].complete,true);

 }finally{await db.close();}
});

test('dated parts receipt does not starve behind older unresolved orders',async()=>{
 const db=await fixture();
 try{
  for(const name of ['2026-11-04_nestwise_income_policy.sql','2026-11-05_nestwise_received_payments.sql','2026-11-29_nestwise_unpaid_cancellation.sql','2026-11-29_nestwise_recorded_payment_reversal.sql','2026-12-04_nestwise_attested_entry_errors.sql'])
   await db.exec(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));
  await db.exec(`update nestwise_integration.configuration set capture_enabled=true,done_or_parts_enabled=true;
   insert into jobs(id) select 'older-'||i from generate_series(1,25) i;
   insert into parts_receipts(id,job_id,status,content_hash,data)
    select 'manual-'||i,'older-'||i,'confirmed','manual:'||i,'{"currency":"USD","expenseCents":1800}'
    from generate_series(1,25) i;
   select nestwise_integration.process_changes(20);select nestwise_integration.process_changes(20);
   insert into jobs(id) values('later-dated');
   insert into parts_receipts(id,job_id,status,content_hash,data) values
    ('later-receipt','later-dated','confirmed',repeat('e',64),'{"currency":"USD","expenseCents":5823,"totalCents":5823,"date":"2026-12-02"}');
   select nestwise_integration.process_changes(20);select nestwise_integration.process_changes(20);`);
  const posted=(await db.query("select body from nestwise_integration.outbox")).rows.map(x=>JSON.parse(x.body));
  assert.equal(posted.length,1);assert.equal(posted[0].type,'job.part_cost_recorded');
  assert.equal(posted[0].amount_cents,5823);assert.equal(posted[0].paid_at,'2026-12-02T00:00:00.000Z');
  const held=(await db.query("select count(*)::int as n from nestwise_integration.order_streams where review_reason='source_requires_review'")).rows[0].n;
  assert.equal(held,25);
 }finally{await db.close();}
});

test('bounded review rotation lets a late Zelle pass 34 blocked heads without changing their holds',async()=>{
 const db=await fixture();
 try{
  for(const name of ['2026-11-04_nestwise_income_policy.sql','2026-11-05_nestwise_received_payments.sql','2026-11-29_nestwise_unpaid_cancellation.sql','2026-11-29_nestwise_recorded_payment_reversal.sql','2026-12-04_nestwise_attested_entry_errors.sql'])
   await db.exec(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));
  await db.exec(`alter table parts_receipts add column inventory_usage_id text;
   update nestwise_integration.configuration set capture_enabled=true,done_or_parts_enabled=true;
   insert into jobs(id) select 'blocked-'||i from generate_series(1,34) i;
   insert into parts_receipts(id,job_id,status,content_hash,data)
    select 'manual-'||i,'blocked-'||i,'confirmed','manual:'||i,'{"currency":"USD","expenseCents":1800}'
    from generate_series(1,34) i;
   select nestwise_integration.process_changes(20);select nestwise_integration.process_changes(20);
   insert into jobs(id) values('fair-late-zelle');
   insert into parts_receipts(id,job_id,status,content_hash,data,inventory_usage_id) values
    ('stock','fair-late-zelle','confirmed','inventory:stock','{"currency":"USD","expenseCents":2032}','stock-use');
   select nestwise_integration.process_changes(20);
   update jobs set status='complete' where id='fair-late-zelle';
   update parts_receipts set data='{"currency":"USD","expenseCents":1016}' where id='stock';
   insert into offline_payments(id,job_id,amount_cents,payment_date,status,method)
    values('88000000-0000-4000-8000-000000000161','fair-late-zelle',68500,'2026-12-04','succeeded','zelle');
   update jobs set payments='[{"id":"88000000-0000-4000-8000-000000000161","source":"offline","status":"succeeded","amount":"685.00"}]',paid=true where id='fair-late-zelle';
   select nestwise_integration.process_changes(20);select nestwise_integration.process_changes(20);`);
  const read=async()=> (await db.query('select body::jsonb body from nestwise_integration.outbox order by order_revision')).rows.map(r=>r.body);
  assert.deepEqual(await read(),[],'same old heads starve the order before the fix');
  await db.exec(await readFile(new URL('../migrations/2026-12-05_nestwise_fair_review_rotation.sql',import.meta.url),'utf8'));
  assert.deepEqual(await read(),[],'migration itself emits no financial events');
  await db.exec('select nestwise_integration.process_changes(20)');
  assert.deepEqual(await read(),[],'hard batch cap remains 20');
  assert.equal((await db.query('select count(*)::int n from nestwise_integration.review_rotation')).rows[0].n,20);
  for(let i=0;i<6;i++)await db.exec('select nestwise_integration.process_changes(20)');
  const events=await read();
  assert.deepEqual(events.map(e=>e.type),['job.financials_finalized','job.payment_recorded']);
  assert.deepEqual(events.map(e=>e.order_revision),[1,2]);
  assert.equal(events[1].amount_cents,68500);
  assert.equal(events[1].paid_at,'2026-12-04T00:00:00.000Z');
  const stream=(await db.query("select captured_revision,processed_capture_revision,review_reason from nestwise_integration.order_streams where job_id='fair-late-zelle'")).rows[0];
  assert.equal(stream.captured_revision,stream.processed_capture_revision);
  assert.equal(stream.review_reason,null);
  assert.equal((await db.query("select count(*)::int n from nestwise_integration.order_streams where review_reason='source_requires_review'")).rows[0].n,34);
  for(let i=0;i<3;i++)await db.exec('select nestwise_integration.process_changes(20)');
  assert.deepEqual(await read(),events,'retries do not generate another payment or cash parts cost');
 }finally{await db.close();}
});

test('paid manual parts append once after Done; unmarked manual and inventory entries stay non-cash',async()=>{
 const db=await fixture();
 try{
  const migration=async name=>db.exec(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));
  await db.exec("alter table parts_receipts add column inventory_usage_id uuid;alter table parts_receipts add column attachment_id text;alter table parts_receipts add column confirmed_by text");
  for(const name of ['2026-11-04_nestwise_income_policy.sql','2026-11-05_nestwise_received_payments.sql','2026-11-29_nestwise_unpaid_cancellation.sql','2026-11-29_nestwise_recorded_payment_reversal.sql','2026-12-02_manual_part_costs.sql','2026-12-04_nestwise_attested_entry_errors.sql','2026-12-05_nestwise_fair_review_rotation.sql']) await migration(name);
  await db.exec(`update nestwise_integration.configuration set capture_enabled=true,done_or_parts_enabled=true;
    insert into jobs(id) values('late-paid'),('second'),('promote');
    update jobs set status='complete' where id='late-paid';
    insert into parts_receipts(id,job_id,status,content_hash,data) values
      ('old-non-cash','late-paid','confirmed','manual:old-non-cash','{"currency":"USD","expenseCents":1900}'),
      ('legacy-receipt','promote','confirmed','manual:legacy-receipt','{"currency":"USD","expenseCents":3300,"totalCents":3300}');`);
  const process=async()=>{for(let i=0;i<4;i++)await db.query('select nestwise_integration.process_changes(20)');};
  const events=async job=>(await db.query('select body::jsonb as body from nestwise_integration.outbox where job_id=$1 order by order_revision',[job])).rows.map(r=>r.body);
  await process();
  assert.deepEqual((await events('late-paid')).map(e=>e.type),['job.financials_finalized']);
  await migration('2026-12-07_nestwise_paid_manual_parts.sql');
  await process();
  assert.deepEqual(await events('promote'),[],'migration does not backfill historical entries');
  const paid={currency:'USD',expenseCents:10659,totalCents:10659,supplier:'ABC  Supply',date:'2026-12-07',nestwisePaidReference:'Invoice X'};
  const add=(id,job,data)=>db.query('select id from public.crm_add_manual_part_cost($1,$2,$3,$4,$5)',[id,job,'',JSON.stringify(data),'owner']);
  assert.equal((await add('paid-after-done','late-paid',paid)).rows.length,1);
  assert.equal((await add('paid-after-done','late-paid',paid)).rows.length,0,'same request retries without a duplicate');
  await assert.rejects(add('another-row','second',{...paid,supplier:'abc supply',nestwisePaidReference:'  INVOICE   X '}),/crm_paid_manual_part_document/);
  await add('cost-only','late-paid',{...paid,nestwisePaidReference:undefined});
  await db.exec(`insert into parts_receipts(id,job_id,status,content_hash,data,inventory_usage_id)
    values('stock-usage','late-paid','confirmed','inventory:usage','{"currency":"USD","expenseCents":1000,"totalCents":1000,"date":"2026-12-07"}','11000000-0000-4000-8000-000000000017');`);
  await process();
  const expected=await events('late-paid');
  assert.deepEqual(expected.map(e=>e.type),['job.financials_finalized','job.part_cost_recorded']);
  assert.deepEqual(expected.map(e=>e.order_revision),[1,2]);
  assert.equal(expected[1].source_fact_id,'receipt:paid-after-done');
  assert.equal(expected[1].amount_cents,10659);
  assert.equal(expected[1].paid_at,'2026-12-07T00:00:00.000Z');
  assert.equal(expected[1].settlement,'paid');
  assert.ok(!JSON.stringify(expected).includes('ABC'));
  const data={...paid,expenseCents:3300,totalCents:3300,nestwisePaidReference:'Invoice Y'};
  await db.query("update public.parts_receipts set data=$1::jsonb where id='legacy-receipt' and job_id='promote'",[JSON.stringify(data)]);
  await process();
  assert.deepEqual((await events('promote')).map(e=>[e.type,e.amount_cents]),[['job.part_cost_recorded',3300]]);
  assert.equal((await db.query("select count(*)::int n from public.parts_receipts where job_id='promote'")).rows[0].n,1);
  await process();
  assert.deepEqual(await events('late-paid'),expected);
 }finally{await db.close();}
});

test('operator retry preserves event identity, is idempotent and cannot bypass financial review',async()=>{
 const db=await fixture();
 try{
  await db.exec(`update nestwise_integration.configuration set capture_enabled=true;insert into jobs(id) values('retry-job');
   insert into offline_payments(id,job_id,amount_cents,payment_date,status,method)
     values('88000000-0000-4000-8000-000000000003','retry-job',100,'2026-09-01','succeeded','cash');
   select nestwise_integration.process_changes();`);
  const item=(await db.query('select * from nestwise_integration.claim_delivery()')).rows[0];
  await db.query("select nestwise_integration.finish_delivery($1,$2,409,'rejected')",[item.id,item.lease_id]);
  const command='88000000-0000-4000-8000-000000000004';
  for(let i=0;i<2;i++)await db.query('select nestwise_integration.retry_delivery($1,$2,$3)',[item.id,command,'owner']);
  assert.equal((await db.query('select count(*)::int as n from nestwise_integration.operator_actions')).rows[0].n,1);
  const retry=(await db.query('select * from nestwise_integration.claim_delivery()')).rows[0];
  assert.equal(retry.body,item.body);assert.equal(retry.id,item.id);
  await db.query("select nestwise_integration.finish_delivery($1,$2,409,'rejected')",[retry.id,retry.lease_id]);
  await db.exec("update order_streams set review_reason='correction'".replace('order_streams','nestwise_integration.order_streams'));
  await assert.rejects(db.query('select nestwise_integration.retry_delivery($1,$2,$3)',[item.id,'88000000-0000-4000-8000-000000000005','owner']),/review_required/);
  const status=(await db.query('select nestwise_integration.sync_status() as s')).rows[0].s;
  assert.equal(status.failed,1);assert.equal(status.review,1);assert.equal(status.orders[0].events[0].id,item.id);
  await assert.rejects(db.exec('delete from nestwise_integration.operator_actions'),/immutable/);
  const refundProof=await prepareVoidedRefund(db);
  await db.query('select nestwise_integration.confirm_customer_refund($1,$2,$3,$4,$5)',refundProof.args);
  await db.exec("update nestwise_integration.order_streams set review_reason='acceptance_hold' where job_id='refund-proof'");
  // Retain review audit evidence in the last fixture for CI dump/restore.
  await db.exec(`insert into jobs(id) values('restore-reviewed');
   insert into parts_receipts(id,job_id,status,content_hash,data) values('restore-receipt','restore-reviewed','confirmed',repeat('b',64),'{"currency":"USD","expenseCents":500}');
   select nestwise_integration.process_changes();select nestwise_integration.process_changes();`);
  const source=(await db.query("select id from nestwise_integration.changes where job_id='restore-reviewed' and source_kind='parts_receipt'")).rows[0];
  await db.query('select nestwise_integration.confirm_source($1,$2,$3,$4,$5)',['88000000-0000-4000-8000-000000000099',source.id,'owner','2026-10-10','Synthetic recovery proof']);
  await db.exec(`update parts_receipts set data='{"currency":"USD","expenseCents":600}' where id='restore-receipt';select nestwise_integration.process_changes()`);
  const changed=(await db.query("select id from nestwise_integration.changes where job_id='restore-reviewed' order by capture_revision desc limit 1")).rows[0];
  await db.query('select nestwise_integration.confirm_cost_correction($1,$2,$3,$4,$5)',['88000000-0000-4000-8000-000000000098',changed.id,'owner','2026-10-10','Synthetic corrected recovery proof']);
  await db.exec("update jobs set status='complete' where id='restore-reviewed';select nestwise_integration.process_changes()");
  const lifecycle=(await db.query("select id from nestwise_integration.changes where job_id='restore-reviewed' order by capture_revision desc limit 1")).rows[0];
  await db.query('select nestwise_integration.confirm_lifecycle($1,$2,$3,$4,$5)',['88000000-0000-4000-8000-000000000097',lifecycle.id,'owner','finalize','Synthetic lifecycle recovery proof']);
  await db.exec("update nestwise_integration.order_streams set review_reason='acceptance_hold' where job_id='restore-reviewed'");
 }finally{await db.close();}
});
