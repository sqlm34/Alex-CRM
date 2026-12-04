// Both owner call views and the existing phone push use this lookup. North
// American numbers must match all ten digits, not merely the last four.
// If a number belongs to more than one CRM name, do not guess who is calling.
export const crmCallerMatch = `left join lateral (
  select case when count(distinct lower(matches.name)) = 1 then (array_agg(matches.name order by matches.structured desc,matches.name))[1] end as name
  from (
    select coalesce(
      case when nullif(btrim(person.customer_first_name),'') is not null
              and nullif(btrim(person.customer_last_name),'') is not null
           then concat_ws(' ',btrim(person.customer_first_name),btrim(person.customer_last_name)) end,
      nullif(btrim(person.customer),''),
      nullif(concat_ws(' ',nullif(btrim(person.customer_first_name),''),nullif(btrim(person.customer_last_name),'')),'')
    ) as name,
    (nullif(btrim(person.customer_first_name),'') is not null and nullif(btrim(person.customer_last_name),'') is not null) as structured
    from jobs person
    where regexp_replace(person.phone,'[^0-9]','','g') in (
      right(regexp_replace(c.caller_phone,'[^0-9]','','g'),10),
      '1'||right(regexp_replace(c.caller_phone,'[^0-9]','','g'),10)
    )
  ) matches
  where regexp_replace(c.caller_phone,'[^0-9]','','g') ~ '^(1)?[2-9][0-9]{9}$'
    and not exists (select 1 from receptionist_web_sessions web where web.provider_call_id=c.provider_call_id)
    and lower(coalesce(matches.name,'')) not in ('','caller','unknown','unknown caller','customer')
) crm_caller on true`
