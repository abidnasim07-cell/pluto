-- One-off: split claims that already have more than one expense, one claim per expense (run once, after split-claims-migration.sql).
-- Moves each extra expense to a new claim with its own RC/PRC, the expense description as title, copied history, and its revision lines.
do $mig$
declare
  c public.claims; it record; r record; nc uuid; i int; rep jsonb := '[]'::jsonb;
  newrc bigint; newprc bigint; appr numeric; ids uuid[];
begin
  for c in
    select * from public.claims cl
     where cl.status <> 'draft'
       and (select count(*) from public.claim_items where claim_id = cl.id) > 1
     order by cl.created_at, cl.claim_number
  loop
    i := 0; ids := '{}';
    for it in
      select id, description from public.claim_items
       where claim_id = c.id order by expense_date, created_at, id
    loop
      i := i + 1;
      if i = 1 then
        nc := c.id;
      else
        newrc := public.next_doc_number(c.org_id, 'rc');
        newprc := case when c.posted_number is not null then public.next_doc_number(c.org_id, 'prc') end;
        insert into public.claims (user_id, org_id, title, description, status, currency, submitted_at,
               reviewed_by, reviewed_at, review_comment, paid_at, payment_reference, auto_approved,
               revised_at, approval_reversed_at, created_at, claim_number, posted_number)
        values (c.user_id, c.org_id, c.title, c.description, c.status, c.currency, c.submitted_at,
               c.reviewed_by, c.reviewed_at, c.review_comment, c.paid_at, c.payment_reference, c.auto_approved,
               c.revised_at, c.approval_reversed_at, c.created_at, newrc, newprc)
        returning id into nc;
        update public.claim_items set claim_id = nc where id = it.id;
        insert into public.claim_events (claim_id, actor_id, from_status, to_status, comment, created_at)
        select nc, actor_id, from_status, to_status, comment, created_at
          from public.claim_events where claim_id = c.id;
      end if;
      ids := ids || nc;
      if nullif(btrim(it.description), '') is not null then
        update public.claims set title = left(btrim(it.description), 140) where id = nc;
      end if;
    end loop;

    -- approved amount follows the items (stays empty where the original had none)
    if c.approved_amount is not null then
      foreach nc in array ids loop
        select coalesce(sum(approved_amount), 0) into appr from public.claim_items where claim_id = nc;
        update public.claims set approved_amount = appr where id = nc;
      end loop;
    end if;

    -- revisions: each changed line goes with its expense
    for r in select * from public.claim_revisions where claim_id = c.id loop
      foreach nc in array ids loop
        declare sub jsonb; delta numeric; cur numeric;
        begin
          select coalesce(jsonb_agg(l), '[]'::jsonb) into sub
            from jsonb_array_elements(r.lines) l
           where (l->>'item_id')::uuid in (select id from public.claim_items where claim_id = nc);
          if jsonb_array_length(sub) > 0 then
            select coalesce(sum(approved_amount), 0) into cur from public.claim_items where claim_id = nc;
            select coalesce(sum((l->>'new')::numeric - (l->>'old')::numeric), 0) into delta from jsonb_array_elements(sub) l;
            if nc = c.id then
              update public.claim_revisions set lines = sub, old_total = cur - delta, new_total = cur where id = r.id;
            else
              insert into public.claim_revisions (org_id, claim_id, old_total, new_total, lines, comment, created_by, created_at, reversed_at)
              values (r.org_id, nc, cur - delta, cur, sub, r.comment, r.created_by, r.created_at, r.reversed_at);
            end if;
          elsif nc = c.id then
            delete from public.claim_revisions where id = r.id;
          end if;
        end;
      end loop;
    end loop;

    rep := rep || jsonb_build_object('from_rc', c.claim_number, 'from_prc', c.posted_number, 'cards',
      (select jsonb_agg(jsonb_build_object('rc', x.claim_number, 'prc', x.posted_number, 'title', x.title,
              'total', x.total_amount, 'appr', x.approved_amount,
              'cats', (select string_agg(ec.name, ',') from public.claim_items ci join public.expense_categories ec on ec.id = ci.category_id where ci.claim_id = x.id))
              order by x.claim_number)
         from public.claims x where x.id = any(ids)));
  end loop;

end $mig$;
