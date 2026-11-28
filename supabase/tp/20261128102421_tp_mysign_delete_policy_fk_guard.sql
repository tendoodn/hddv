-- Avoid cross-table RLS recursion. Existing FK prevents deletion of schools with teachers.
alter policy tp_mysign_school_delete_empty on public.tp_mysign_schools using (group_id=(select tp_private.my_group_id()) and ((select tp_private.is_leader()) or created_by=(select auth.uid())));
