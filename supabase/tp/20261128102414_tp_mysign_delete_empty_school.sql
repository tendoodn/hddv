grant delete on public.tp_mysign_schools to authenticated;
create policy tp_mysign_school_delete_empty on public.tp_mysign_schools for delete to authenticated
using (group_id=(select tp_private.my_group_id()) and ((select tp_private.is_leader()) or created_by=(select auth.uid())) and not exists (select 1 from public.tp_mysign_teachers t where t.school_id=tp_mysign_schools.id));
