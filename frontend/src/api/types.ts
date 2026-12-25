export type Role = 'user' | 'first-level' | 'admin';
export type Priority = 'low' | 'medium' | 'high' | 'critical';
export type ColorRole = 'neutral' | 'primary' | 'secondary' | 'tertiary' | 'success' | 'warning' | 'error';

export interface Me {
  sub: string;
  username: string;
  name: string;
  email: string | null;
  roles: Role[];
  /** Recht auf die Seite „Links“ */
  links: Level;
  /** Standorte des UHD-Kontos (sonst leer; die Administration sieht alle) */
  sites: SiteRef[];
  /** Rechte der UHD-Rolle(n) */
  rights: Record<RightArea, Level>;
}

export type Level = 'none' | 'read' | 'write';
export type RightArea = 'accounts' | 'approvers' | 'stats' | 'stock' | 'onbehalf' | 'transfer' | 'links';
export interface SiteRef { id: string; name: string }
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
}
export interface Category {
  id: string;
  name: string;
  description: string;
  icon: string;
  items: CatalogItem[];
}
export interface CatalogItemDetail extends Omit<CatalogItem, 'keywords'> {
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
  version: number;
  overdue: boolean;
  beneficiary_mode: BeneficiaryMode;
  beneficiary_count: number;
  site_id?: string | null;
  site_name?: string | null;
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
  /** Bearbeitung durch den UHD des Standorts oder die Administration, mit den Rechten der dortigen Rolle; sonst null */
  support: { stock: Level; transfer: Level } | null;
}

/** site_ids null = alle Standorte (Administration) */
export interface Agent { sub: string; display_name: string; email: string | null; site_ids: string[] | null }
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
