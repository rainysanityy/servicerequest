export type Role = 'user' | 'first-level' | 'admin';
export type Priority = 'low' | 'medium' | 'high' | 'critical';
export type ColorRole = 'neutral' | 'primary' | 'secondary' | 'tertiary' | 'success' | 'warning' | 'error';

export interface Me {
  sub: string;
  username: string;
  name: string;
  email: string | null;
  roles: Role[];
  /** Abschaltbare Bereiche */
  modules?: ModuleStates;
}
/** Buchungsbereiche */
export type ModuleId = 'fleet' | 'rooms' | 'appointments';
/** Alles, was die Administration je Rolle ein- und ausschaltet */
export type AreaId = ModuleId | 'links' | 'stats' | 'assistant' | 'feedback';
/** ausgeschaltet, benutzen oder verwalten bzw. bearbeiten */
export type ModuleLevel = 'off' | 'use' | 'manage';
/** sidebar = Menüpunkt in der Seitenleiste, manager = hat die Verwalterrolle des Bereichs */
export type ModuleStates = Record<AreaId, { level: ModuleLevel; sidebar: boolean; manager: boolean }> & { /** für die eigene Rolle ausgeblendet, ohne Buchungen (dort: sidebar) */ hiddenNav?: NavId[] };
/** Punkte der Seitenleiste; „Admin“ lässt sich nicht ausblenden */
export type NavId = ModuleId | 'start' | 'catalog' | 'tickets' | 'approvals' | 'links' | 'stats' | 'support' | 'accounts' | 'news';

export interface LinkItem { id: string; category_id: string | null; title: string; url: string; note: string; icon: string }
/** parent_id gesetzt = Unterkategorie (nur eine Ebene); color: '' (automatisch) | Farbton | #rrggbb */
export interface LinkCategory { id: string; parent_id: string | null; name: string; color: string }
export interface LinkList { canEdit: boolean; links: LinkItem[]; categories: LinkCategory[] }

export interface WhenCond { field: string; equals: string | boolean }
export interface FieldOption { value: string; label: string }
export interface FieldDef {
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'email' | 'number' | 'date' | 'checkbox' | 'select';
  required?: boolean;
  help?: string;
  maxLength?: number;
  pattern?: string;
  min?: number;
  max?: number;
  options?: FieldOption[];
  when?: WhenCond | { anyOf: WhenCond[] } | { allOf: WhenCond[] };
  requiredIfAny?: string[];
  prefill?: 'email' | 'name' | 'personnelNo';
  section?: string;
}
export interface FormSchema { fields: FieldDef[]; requireOneOf?: string[]; requireOneOfHint?: string }

export interface CatalogItem {
  id: string;
  category_id: string;
  name: string;
  description: string;
  requires_approval: boolean;
  allow_group: boolean;
  popular: boolean;
  /** Suchbegriffe aus der Katalogpflege (Umgangssprache → Antrag) */
  keywords: string;
  /** eigenes Symbol, leer = Symbol der Kategorie */
  icon: string;
}
export interface Category {
  id: string;
  name: string;
  description: string;
  icon: string;
  items: CatalogItem[];
}
export interface CatalogItemDetail extends Omit<CatalogItem, 'keywords' | 'icon'> {
  /** eigenes Symbol des Antrags, sonst das der Kategorie; fehlt in der Vorschau der Katalogpflege */
  icon?: string;
  category_name: string;
  form_schema: FormSchema;
  default_priority: Priority;
}

export interface TicketListItem {
  id: string;
  number: string | null;
  title: string | null;
  status: string;
  status_label: string;
  status_color: ColorRole;
  is_final: boolean;
  priority: Priority;
  category_id: string;
  category_name: string;
  catalog_item_id?: string | null;
  item_name: string | null;
  /** Symbol des Katalogeintrags, sonst das der Kategorie */
  icon: string;
  requester_sub: string;
  requester_name: string;
  assignee_sub: string | null;
  assignee_name: string | null;
  response_due_at: string | null;
  due_at: string | null;
  first_response_at?: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  closed_at: string | null;
  /** Suche im Support: Fundstelle, wenn der Begriff nicht in Nummer, Titel oder Name steht */
  found_in?: 'text' | 'message' | null;
  version: number;
  overdue: boolean;
  beneficiary_mode: BeneficiaryMode;
  beneficiary_count: number;
  snoozed_until?: string | null;
  snooze_note?: string | null;
}

export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }

export interface Comment {
  id: string;
  body: string;
  internal: boolean;
  author_role: string;
  author_name: string;
  created_at: string;
  mine: boolean;
}
export interface TicketEvent {
  event_type: string;
  from_value: string | null;
  to_value: string | null;
  created_at: string;
  actor_name: string | null;
}
export interface TicketDetail {
  ticket: TicketListItem & {
    description: string;
    form_data: Record<string, unknown>;
    form_schema: FormSchema | null;
    first_response_at: string | null;
    anonymized: boolean;
    requester_email?: string | null;
    merged_into?: string | null;
    merged_into_number?: string | null;
    /** angelegt im Auftrag durch UHD/Administration */
    created_by_name?: string | null;
  };
  viewer: 'requester' | 'support' | 'beneficiary';
  beneficiaries: Beneficiary[];
  comments: Comment[];
  events: TicketEvent[];
  allowedTransitions: { code: string; label: string }[];
  approval: Approval | null;
  canComment: boolean;
  canInternalComment: boolean;
}

export interface Agent { sub: string; display_name: string; email: string | null }
export interface Solution { id: string; category_id: string | null; title: string; body: string; active?: boolean; self_service?: boolean; keywords?: string }

export interface Approval {
  approver_email: string;
  state: 'pending' | 'approved' | 'rejected';
  decided_via: 'approver' | 'support' | null;
  comment: string | null;
  created_at: string;
  decided_at: string | null;
  decided_by_name: string | null;
  decided_by_username: string | null;
  decided_by_first_seen: string | null;
  approver_has_account: boolean;
  /** Stand der Freischaltung als Abteilungsleitung (null = nie beantragt) */
  approver_verification: 'requested' | 'approved' | 'rejected' | 'revoked' | null;
  approver_name: string | null;
}

/* ---------------------------------------------------------------- Gruppenanträge */
export type BeneficiaryMode = 'self' | 'persons' | 'department';
export interface Beneficiary {
  id: string;
  position: number;
  kind: 'person' | 'department';
  name: string;
  personnel_no: string | null;
  email: string | null;
  member_count: number | null;
  include_future: boolean;
  note: string | null;
  done_at: string | null;
  done_by_name: string | null;
  has_account: boolean;
}
export interface PersonInput { name: string; personnelNo: string; email: string }
export interface DepartmentInput { name: string; memberCount?: number; includeFuture: boolean; note: string }
export type BeneficiariesPayload =
  | { mode: 'persons'; persons: PersonInput[] }
  | { mode: 'department'; department: DepartmentInput };

/* ---------------------------------------------------------------- Benachrichtigungen */
export interface AppNotification {
  id: string;
  /** null bei Meldungen ohne Ticket (Abteilungsleitung, Vertretung) – dann führt link dorthin */
  ticket_id: string | null;
  link: string | null;
  kind: string;
  message: string;
  created_at: string;
  read_at: string | null;
  number: string;
  title: string;
  actor_name: string | null;
}
export interface NotificationList { items: AppNotification[]; unread: number; unreadTicketIds: string[] }
