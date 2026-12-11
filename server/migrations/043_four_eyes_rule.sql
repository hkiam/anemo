-- Rückmeldung FB-3: Vier-Augen-Prinzip bei der Testfall-Freigabe je Projekt (Standard an). Ist es aus, darf auch die
-- Person freigeben, die die freigegebene Version geschrieben hat – solche Selbstfreigaben bleiben erkennbar
-- (approved_by = Autor der freigegebenen Version) und werden in Testfall, Ereignis und Release-Cockpit ausgewiesen.
alter table project add column four_eyes_approval boolean not null default true;
