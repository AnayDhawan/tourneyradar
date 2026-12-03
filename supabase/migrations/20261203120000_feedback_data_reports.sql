-- "Report wrong info" on a tournament page (#270) stores its report in public.feedback,
-- next to the star ratings, instead of a new table.
--
-- A report has no star rating, names the tournament it is about, and must say what is
-- wrong. Everything here is additive: existing rows become kind 'rating' and keep their
-- rating, and the old insert (player_id, rating, comment, page_url) works unchanged, so
-- this can be applied before or after the code that sends reports is deployed. Until it
-- is applied, the report form falls back to a prefilled GitHub issue link.
--
-- The insert-only RLS policy from 20261006120000 still applies to every row: anyone can
-- add a report, signed out or not, and only the service role can read them.

begin;

alter table public.feedback
  add column if not exists kind text not null default 'rating',
  add column if not exists tournament_id text;

alter table public.feedback alter column rating drop not null;

alter table public.feedback
  drop constraint if exists feedback_kind_valid,
  drop constraint if exists feedback_kind_shape,
  drop constraint if exists feedback_tournament_id_length;
alter table public.feedback
  add constraint feedback_kind_valid check (kind in ('rating', 'data_problem')),
  add constraint feedback_kind_shape check (
    (kind = 'rating' and rating is not null)
    or (
      kind = 'data_problem'
      and tournament_id is not null
      and char_length(btrim(coalesce(comment, ''))) > 0
    )
  ),
  add constraint feedback_tournament_id_length check (char_length(tournament_id) <= 64);

create index if not exists feedback_data_problem_idx
  on public.feedback (tournament_id, created_at desc)
  where kind = 'data_problem';

commit;
