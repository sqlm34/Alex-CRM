var EmilyCallRecovery20261202 = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // worker/receptionist/reconciliation.ts
  var reconciliation_exports = {};
  __export(reconciliation_exports, {
    reconcileRetellCalls: () => reconcileRetellCalls,
    reconciliationHealth: () => reconciliationHealth
  });

  // worker/receptionist/mode.ts
  function liveModeAllowed(env) {
    return env.AI_RECEPTIONIST_DEPLOYMENT === "production" && env.AI_RECEPTIONIST_LIVE_ENABLED === "true";
  }

  // shared/receptionist-area.ts
  var northIndianapolisDefaults = {
    primaryZips: ["46240", "46250", "46260", "46268"],
    candidateZips: ["46220", "46236", "46256", "46278", "46280", "46290"]
  };
  var indianapolisCandidateZips = [...northIndianapolisDefaults.primaryZips, ...northIndianapolisDefaults.candidateZips];

  // shared/receptionist.ts
  var ReceptionistError = class extends Error {
    status;
    constructor(message, status = 400) {
      super(message);
      this.status = status;
    }
  };
  function object(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new ReceptionistError("Expected an object");
    return value;
  }
  function textField(input, key, max = 200, optional = false) {
    const value = input[key];
    if (optional && (value === void 0 || value === "")) return "";
    if (typeof value !== "string" || !value.trim() || value.length > max || [...value].some((char) => char.charCodeAt(0) <= 8)) throw new ReceptionistError(`Invalid ${key}`);
    return value.trim();
  }

  // worker/receptionist/retell.ts
  var RETELL_TOOL_BODY_LIMIT = 65536;
  var RETELL_WEBHOOK_BODY_LIMIT = 1024 * 1024;
  async function limitedBody(request, limit = RETELL_TOOL_BODY_LIMIT) {
    if (!request.body) throw new ReceptionistError("Missing body");
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) {
          await reader.cancel();
          throw new ReceptionistError("Payload too large", 413);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }
  function retellCall(value, agentId, allowedNumber) {
    const call = object(value);
    if (call.agent_id !== agentId || call.to_number !== allowedNumber || call.direction !== "inbound" || call.call_type !== "phone_call") throw new ReceptionistError("Call not authorized", 403);
    const id = textField(call, "call_id", 100);
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new ReceptionistError("Invalid call ID");
    return { id, caller: textField(call, "from_number", 30), destination: allowedNumber, provider: "retell", ended: ["ended", "error"].includes(String(call.call_status)) };
  }
  function retellMetrics(value, now = Date.now()) {
    const record = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
    const number = (v, max) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null;
    const call = record(value);
    const timestamp = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 9466848e5 && v <= now + 3e5 ? v : null;
    const start = timestamp(call.start_timestamp), end = timestamp(call.end_timestamp);
    return {
      startedAt: start === null ? null : new Date(start).toISOString(),
      endedAt: start !== null && end !== null && end >= start ? new Date(end).toISOString() : null,
      // Retell combined_cost is cents; missing metadata must not become zero.
      costCents: number(record(call.call_cost).combined_cost, 1e8),
      latencyMs: number(record(record(call.latency).e2e).p50, 3e5),
      durationMs: (Number.isSafeInteger(call.duration_ms) ? number(call.duration_ms, 864e5) : null) ?? (start !== null && end !== null && end >= start ? number(end - start, 864e5) : null),
      disconnectReason: ["user_hangup", "agent_hangup", "call_transfer", "inactivity", "max_duration_reached"].includes(String(call.disconnection_reason)) ? String(call.disconnection_reason) : null
    };
  }

  // worker/receptionist/reconciliation.ts
  async function reconcileRetellCalls(sql, env, fetcher = fetch, now = Date.now()) {
    const result = { checked: 0, recovered: 0, deferred: 0, failed: 0 };
    if (env.AI_RECEPTIONIST_ENABLED !== "true" || !liveModeAllowed(env) || !env.RETELL_WEBHOOK_API_KEY || !env.RETELL_AGENT_ID || !env.RETELL_TEST_PHONE) return result;
    const [configuration] = await sql.query("select settings from receptionist_settings where singleton=true");
    const settings = configuration?.settings;
    if (!settings?.enabled || settings.testMode !== false) return result;
    const rows = await sql.query(`select c.id,c.provider_call_id,c.caller_phone,c.started_at
    from receptionist_calls c left join receptionist_events r on r.event_key=c.id||':provider_reconcile'
    where c.provider='retell' and c.id='retell:'||c.provider_call_id
      and c.started_at<now()-interval '5 minutes' and c.started_at>now()-interval '7 days'
      and not exists(select 1 from receptionist_web_sessions w where w.provider_call_id=c.provider_call_id)
      and not exists(select 1 from receptionist_deleted_calls d where d.call_id=c.id)
      and not exists(select 1 from receptionist_events e where e.call_id=c.id and e.event_type='call_analyzed')
      and (r.event_key is null or (r.event_type<>'call_reconciled' and r.created_at<now()-interval '15 minutes'))
    order by r.created_at asc nulls first,c.started_at asc limit 6`);
    for (const row of rows) {
      const key = `${row.id}:provider_reconcile`;
      const [lease] = await sql.query(`insert into receptionist_events(event_key,call_id,event_type)
      select $1,$2,'call_reconcile_checking' where exists(select 1 from receptionist_calls where id=$2)
        and not exists(select 1 from receptionist_deleted_calls where call_id=$2)
      on conflict(event_key) do update set event_type='call_reconcile_checking',created_at=now()
      where receptionist_events.event_type<>'call_reconciled' and receptionist_events.created_at<now()-interval '15 minutes'
      returning event_key`, [key, row.id]);
      if (!lease) continue;
      result.checked++;
      let status = "call_reconcile_failed";
      try {
        if (typeof row.provider_call_id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(row.provider_call_id)) throw Error("Invalid stored call");
        const response = await fetcher(`https://api.retellai.com/v2/get-call/${encodeURIComponent(row.provider_call_id)}`, {
          method: "GET",
          headers: { Authorization: `Bearer ${env.RETELL_WEBHOOK_API_KEY}` },
          redirect: "manual",
          signal: AbortSignal.timeout(8e3)
        });
        if (!response.ok || !response.headers.get("content-type")?.toLowerCase().includes("application/json")) throw Error("Provider unavailable");
        const provider = JSON.parse(await limitedBody(new Request("https://internal.invalid", {
          method: "POST",
          body: response.body,
          duplex: "half"
        }), 8 * 1024 * 1024));
        const call = retellCall(provider, env.RETELL_AGENT_ID, env.RETELL_TEST_PHONE);
        if (call.id !== row.provider_call_id || call.caller !== row.caller_phone) throw Error("Provider identity mismatch");
        const metrics = retellMetrics(provider, now);
        const savedStart = new Date(String(row.started_at)).getTime();
        if (!metrics.startedAt || !Number.isFinite(savedStart) || Math.abs(Date.parse(metrics.startedAt) - savedStart) > 2e3) throw Error("Provider start mismatch");
        if (!call.ended) {
          status = "call_reconcile_ongoing";
          result.deferred++;
          continue;
        }
        if (!metrics.endedAt || metrics.durationMs === null) throw Error("Missing terminal evidence");
        const updated = await sql.query(`update receptionist_calls c set
        ended_at=$2::timestamptz,duration_ms=$3::bigint,
        cost_cents=coalesce($4::numeric,c.cost_cents),latency_ms=coalesce($5::numeric,c.latency_ms),
        disconnect_reason=coalesce($6::text,c.disconnect_reason),
        outcome=case when c.outcome='in_progress' then 'ended' else c.outcome end
        where c.id=$1 and c.provider='retell' and c.provider_call_id=$7
          and c.caller_phone=$8 and c.started_at=$9::timestamptz
          and not exists(select 1 from receptionist_deleted_calls d where d.call_id=c.id)
          and not exists(select 1 from receptionist_events e where e.call_id=c.id and e.event_type='call_analyzed')
        returning c.id`, [
          row.id,
          metrics.endedAt,
          metrics.durationMs,
          metrics.costCents,
          metrics.latencyMs,
          metrics.disconnectReason,
          row.provider_call_id,
          row.caller_phone,
          row.started_at
        ]);
        if (updated.length) result.recovered++;
        status = metrics.costCents === null ? "call_reconcile_waiting_metrics" : "call_reconciled";
        if (metrics.costCents === null) result.deferred++;
      } catch {
        result.failed++;
      } finally {
        await sql.query("update receptionist_events set event_type=$2 where event_key=$1 and event_type='call_reconcile_checking'", [key, status]);
      }
    }
    if (result.checked) console.info("Receptionist recovery", JSON.stringify(result));
    return result;
  }
  async function reconciliationHealth(sql) {
    const [health] = await sql.query(`select
    count(*) filter(where event_type='call_reconciled')::int as recovered_calls,
    count(*) filter(where event_type='call_reconcile_failed')::int as failed_checks,
    count(*) filter(where event_type in ('call_reconcile_checking','call_reconcile_ongoing','call_reconcile_waiting_metrics'))::int as pending_checks,
    max(created_at) as last_check_at
    from receptionist_events where event_key like '%:provider_reconcile'`);
    return health;
  }
  return __toCommonJS(reconciliation_exports);
})();
