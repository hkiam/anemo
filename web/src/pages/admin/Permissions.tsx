import { useState } from 'react';
import { api, useApi } from '../../api.ts';

/** Instanzweite Rechte neben den Projektrollen (ADR-0027); Vergabe an Benutzer oder Gruppen. */
export interface PermissionGrant { principalType: 'user' | 'group'; principalId: string; name: string; permission: string; grantedBy: string; grantedAt: string }
interface Grants { permissions: string[]; grants: PermissionGrant[] }

export const PERMISSION_LABEL: Record<string, string> = { PROJECT_TRANSFER: 'Projekte übertragen', FEEDBACK_TRIAGE: 'Rückmeldungen bearbeiten' };
const PERMISSION_HINT: Record<string, string> = {
  PROJECT_TRANSFER: 'ganze Projekte exportieren und importieren; zusätzlich Projektadministration im Projekt nötig',
  FEEDBACK_TRIAGE: 'alle Rückmeldungen sehen, bewerten und beantworten – auch für KI-Agenten über MCP; Bildschirmfotos nur aus sichtbaren Projekten',
};

export function usePermissionGrants() {
  return useApi<Grants>('/api/admin/permissions');
}

export const grantsOf = (data: Grants | undefined, type: 'user' | 'group', id: string | undefined) =>
  (data?.grants ?? []).filter((g) => g.principalType === type && g.principalId === id).map((g) => g.permission);

/** Schalter für die instanzweiten Rechte im Bearbeitungsdialog; `commit` speichert Änderungen nach dem Anlegen/Speichern. */
export function useTransferPermission(type: 'user' | 'group', id: string | undefined) {
  const grants = usePermissionGrants();
  const initial = grantsOf(grants.data, type, id);
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const checked = (p: string) => changed[p] ?? initial.includes(p);
  return {
    checkbox: (
      <>{Object.keys(PERMISSION_LABEL).map((p) => (
        <label key={p} className="row"><input type="checkbox" checked={checked(p)} disabled={!grants.data} onChange={(e) => setChanged((c) => ({ ...c, [p]: e.target.checked }))} style={{ width: 'auto' }} />
          {PERMISSION_LABEL[p]} ({PERMISSION_HINT[p]})</label>
      ))}</>
    ),
    async commit(principalId: string) {
      for (const [permission, granted] of Object.entries(changed)) {
        if (granted !== initial.includes(permission)) await api('PUT', '/api/admin/permissions', { principalType: type, principalId, permission, granted });
      }
    },
  };
}
