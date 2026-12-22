-- Rollback for 0157 (internal evaluation). Safe by design: it refuses to run
-- while any evaluation exists, so no record a person wrote is ever dropped by
-- a rollback. To roll back after use, first export what you need and archive
-- it elsewhere, then ask for a deliberate removal.
do $$
begin
  if to_regclass('public.ie_evaluations') is not null and exists (select 1 from public.ie_evaluations) then
    raise exception 'Internal evaluation has records, so 0157 won''t be rolled back. Nothing was changed.';
  end if;
end $$;

drop function if exists public.ie_audit_pack(), public.ie_calendar(date, date), public.ie_state(uuid), public.ie_withdraw_release(uuid, text), public.ie_release_output(uuid, integer, text, text, uuid),
  public.ie_approve_output(uuid, integer), public.ie_save_output(jsonb), public.ie_hash(jsonb, boolean), public.ie_save_invite(jsonb), public.ie_save_impact(jsonb),
  public.ie_task_link(uuid, uuid, text), public.ie_action_note(jsonb), public.ie_save_action(jsonb), public.ie_save_finding(jsonb), public.ie_respond(jsonb),
  public.ie_save_korero(jsonb), public.ie_save_excerpt(jsonb), public.ie_withdraw_contribution(uuid), public.ie_correct_contribution(uuid, integer, jsonb),
  public.ie_share_contribution(uuid, integer, uuid[]), public.ie_save_contribution(jsonb), public.ie_set_lead(uuid, uuid, boolean), public.ie_set_stage(uuid, integer, text, text, text),
  public.ie_save_evaluation(jsonb), public.ie_audience(uuid), public.ie_date(jsonb, text), public.ie_txt(jsonb, text, integer), public.ie_fail(text, text),
  public.ie_log(uuid, text, text, uuid, text, text, text), public.ie_can_read(uuid), public.ie_can_see(uuid), public.ie_is_lead(uuid);
drop table if exists public.ie_history, public.ie_releases, public.ie_outputs, public.ie_whanau_invites, public.ie_impacts, public.ie_action_notes, public.ie_actions,
  public.ie_findings, public.ie_responses, public.ie_korero, public.ie_excerpts, public.ie_contribution_audience, public.ie_contribution_versions,
  public.ie_contributions, public.ie_leads, public.ie_evaluations;
drop function if exists public.ie_my_staff(), public.ie_is_admin(), public.ie_is_mgmt();
