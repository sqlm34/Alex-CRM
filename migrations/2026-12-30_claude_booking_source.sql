-- Lets an order carry the source "Claude". The Worker also does this by itself (allowClaudeSource in worker/mcp/health.ts).
begin;
set local lock_timeout = '3s';
alter table jobs drop constraint if exists jobs_booking_source_detail_check;
alter table jobs add constraint jobs_booking_source_detail_check
  check (booking_source_detail is null or booking_source_detail in ('actions_center','voice_assistant','phone_assistant','mcp_assistant','claude_assistant'));
commit;
