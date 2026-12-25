import type { Level, Me, RightArea } from '../api/types';

const RANK: Record<Level, number> = { none: 0, read: 1, write: 2 };

/** Recht der eigenen UHD-Rolle(n); die Administration hat überall „write“, Mitarbeitende „none“. Entscheidend prüft der Server. */
export const may = (me: Me, area: RightArea, need: 'read' | 'write' = 'read') => RANK[me.rights[area]] >= RANK[need];
