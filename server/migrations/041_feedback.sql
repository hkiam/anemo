-- Rückmeldungen aus der Oberfläche (Fehler, Funktionswünsche, Fragen): gesammelt, von Menschen oder Agenten bewertet
-- und abgearbeitet. Bildschirmfoto und Protokoll sind optional und vom Meldenden ausdrücklich angehängt.

create table feedback (
  id             uuid primary key default uuidv7(),
  number         integer generated always as identity unique,
  kind           text not null check (kind in ('BUG', 'FEATURE', 'QUESTION')),
  title          text not null,
  description    text not null default '',
  author         text not null,
  -- Projekt der Ansicht beim Melden: Bildschirmfoto/Protokoll sieht nur, wer das Projekt sehen darf
  project_id     uuid references project(id) on delete set null,
  context        jsonb,
  log            jsonb,
  screenshot     bytea,
  screenshot_type text,
  status         text not null default 'NEW' check (status in ('NEW', 'ACCEPTED', 'PLANNED', 'IN_PROGRESS', 'DONE', 'REJECTED', 'DUPLICATE')),
  priority       text check (priority in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  labels         text[] not null default '{}',
  -- Bewertung (Einschätzung, Ursache, Vorschlag) – intern; Antwort – sieht der Meldende
  assessment     text,
  response       text,
  duplicate_of   uuid references feedback(id) on delete set null,
  fixed_in       text,
  handled_by     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index feedback_status_idx on feedback(status, created_at desc);
create index feedback_author_idx on feedback(author, created_at desc);

alter table global_permission drop constraint global_permission_permission_check;
alter table global_permission add constraint global_permission_permission_check check (permission in ('PROJECT_TRANSFER', 'FEEDBACK_TRIAGE'));
