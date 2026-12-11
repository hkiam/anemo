-- Rückmeldung FB-4: Vorgangstyp des Tickets (Jira: Bug, Story, Aufgabe …; OpenProject: Arbeitspakettyp) am Verweis,
-- abgeglichen wie Titel und Status; in der Abfragesprache als „tickettyp“ filterbar.
alter table external_reference add column issue_type text;
