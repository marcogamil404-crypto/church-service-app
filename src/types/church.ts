/**
 * Types definition for "كنيسة العذراء والملاك كفر أسعد" service management system
 */

export type UserRole = 'admin' | 'servant' | 'priest' | 'finance';

export interface Person {
  id: string;
  fullName: string;
  nationalId?: string;
  phone?: string;
  secondaryPhone?: string;
  dateOfBirth?: string; // YYYY-MM-DD
  gender?: 'male' | 'female';
  address?: string;
  area?: string;
  confessionFather?: string;
  notes?: string;
  healthNotes?: string;
  occupation?: string;
  serviceGroups?: ServiceGroup[];
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  updatedBy?: string;
}

export type ServiceGroup =
  | 'nursery'
  | 'primary_a'
  | 'primary_b'
  | 'primary'
  | 'prep'
  | 'sec'
  | 'youth'
  | 'general';

export type ServantPermissionScope = 'stage_wide' | 'classes_only';

export interface User {
  id: string;
  personId?: string; // Link to central Person
  name: string;
  username: string;
  password?: string;
  role: UserRole;
  phone: string;
  email?: string;
  assignedStageIds: string[]; // Stages this servant is authorized to manage
  assignedClassIds?: string[]; // Specific classes assigned to this servant
  permissionScope?: ServantPermissionScope; // Explicit 'stage_wide' grants all classes in assignedStageIds; otherwise strictly scoped to assignedClassIds
  assignedServiceGroups?: ServiceGroup[]; // Broader service groups (primary, prep, sec, etc.)
  authUid?: string; // Verified Firebase Authentication UID bound to this profile
  emailVerifiedAt?: string; // Timestamp when verified Firebase Auth binding occurred
  isActive: boolean;
  avatar?: string;
  createdAt: string;
  lastLogin?: string;
}

export type ServantJoinRequestStatus = 'pending' | 'approved' | 'rejected';

export interface ServantJoinRequest {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  requestedStageOrService?: string;
  status: ServantJoinRequestStatus;
  createdAt: unknown;
  reviewedAt?: unknown;
  reviewedBy?: string;
  approvedUserId?: string;
  adminNotes?: string;
}

export interface Stage {
  id: string;
  name: string;
  description: string;
  code: string;
  iconName: string;
  meetingDay: string;
  meetingTime: string;
  order: number;
  isActive: boolean;
}

export interface ClassRoom {
  id: string;
  stageId: string;
  name: string;
  gradeLevel: string;
  servantIds: string[];
  servantNames?: Record<string, string>;
}

export interface TransferRecord {
  id: string;
  date: string;
  fromStageId: string;
  fromStageName?: string;
  fromClassId: string;
  fromClassName?: string;
  toStageId: string;
  toStageName?: string;
  toClassId: string;
  toClassName?: string;
  reason?: string;
  transferredByServantName: string;
}

export type DataIssueCategory = 'missing' | 'invalid' | 'warning';

export type DataIssueField = 'nationalId' | 'parentPhone' | 'phone' | 'birthDate' | 'stageAge';

export interface DataIssueRecord {
  field: DataIssueField;
  code: string;
  category: DataIssueCategory;
  message: string;
}

export interface Student {
  id: string;
  personId?: string; // Link to central Person
  fullName: string;
  gender: 'male' | 'female';
  birthDate: string; // YYYY-MM-DD
  nationalId?: string;
  phone?: string;
  parentName: string;
  parentPhone: string;
  parentJob?: string;
  address: string;
  stageId: string;
  classId: string;
  assignedServantId?: string;
  assignedServantName?: string;
  confessionFather?: string; // أب الاعتراف
  notes?: string;
  healthNotes?: string;
  isActive: boolean;
  registrationDate: string;
  statusHistory: TransferRecord[];
  dataIssues?: DataIssueRecord[];
}

export type MeetingType = 
  | 'sunday_school'    // مدارس الأحد
  | 'liturgy'          // القداس الإلهي
  | 'bible_study'      // درس الكتاب
  | 'prayer_meeting'   // اجتماع صلاة
  | 'tasbeha'          // التسبحة الكيهكية / الأسبوعية
  | 'activity'         // نشاط / يوم روحي

export type AttendanceStatus = 'present' | 'absent' | 'excused' | 'late';

export interface AttendanceEntry {
  studentId: string;
  status: AttendanceStatus;
  notes?: string;
  arrivedTime?: string;
}

export interface AttendanceRecord {
  id: string;
  date: string; // YYYY-MM-DD
  meetingType: MeetingType;
  stageId: string;
  stageName?: string; // Preserved historical stage name snapshot
  classId: string;
  className?: string; // Preserved historical class name snapshot
  recordedByServantId: string;
  recordedByName: string;
  recordedAt: string;
  lastModifiedBy?: string;
  lastModifiedById?: string;
  lastModifiedAt?: string;
  notes?: string;
  entries: AttendanceEntry[];
}

export interface VisitationFollowUp {
  id: string;
  studentId: string;
  stageId?: string; // Student's stage ID (e.g. stage_prim_a, stage_prep)
  stageName?: string; // Preserved historical stage name snapshot
  classId?: string; // Optional historical class ID reference
  className?: string; // Preserved historical class name snapshot
  serviceGroup?: ServiceGroup; // Broader service group (primary, prep, sec, etc.)
  servantId: string;
  servantName: string;
  date: string;
  type: 'call' | 'visit' | 'whatsapp';
  status: 'pending' | 'completed' | 'unreachable';
  notes: string;
  nextFollowUpDate?: string;
}

export type FamilyRelationship =
  | 'father'
  | 'mother'
  | 'son'
  | 'daughter'
  | 'grandfather'
  | 'grandmother'
  | 'brother'
  | 'sister'
  | 'uncle'
  | 'aunt'
  | 'other';

export interface FamilyMember {
  id: string;
  personId?: string; // Link to central Person
  name: string;
  nationalId?: string; // الرقم القومي (14 رقماً)
  relationship: FamilyRelationship;
  customRelationship?: string;
  gender: 'male' | 'female';
  birthDate?: string; // YYYY-MM-DD
  phone?: string;
  occupation?: string;
  confessionFather?: string;
  notes?: string;
  studentId?: string; // Optional link to an existing Sunday School student
}

export interface Family {
  id: string;
  familyName: string;
  headOfHousehold: string;
  phone: string;
  secondaryPhone?: string;
  address: string;
  area?: string;
  confessionFather?: string;
  notes?: string;
  serviceGroups?: ServiceGroup[];
  createdAt: string;
  updatedAt?: string;
  updatedBy?: string;
  members: FamilyMember[];
}

// --- Ministries & Service Groups ---
export type MinistryCategory =
  | 'sunday_school'
  | 'youth'
  | 'scouts'
  | 'choir'
  | 'tasbeha'
  | 'bible_study'
  | 'family'
  | 'servant_prep'
  | 'care'
  | 'other';

export interface Ministry {
  id: string;
  name: string;
  description: string;
  category: MinistryCategory;
  responsibleServantIds: string[];
  meetingDay?: string;
  meetingTime?: string;
  location?: string;
  isActive: boolean;
  memberPersonIds?: string[]; // Links to central Person records
  createdAt: string;
  updatedAt?: string;
}

// --- Church Events & Liturgical Calendar ---
export type ChurchEventType =
  | 'liturgy'
  | 'meeting'
  | 'trip'
  | 'retreat'
  | 'spiritual_day'
  | 'feast'
  | 'other';

export interface ChurchEvent {
  id: string;
  title: string;
  eventType: ChurchEventType;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime?: string;
  location: string;
  description?: string;
  ministryId?: string;
  organizerServantId?: string;
  maxParticipants?: number;
  participantPersonIds?: string[];
  status: 'upcoming' | 'ongoing' | 'completed' | 'cancelled';
  createdAt: string;
  updatedAt?: string;
}

// --- Financial Management ---
export type TransactionType = 'income' | 'expense' | 'donation';
export type FinancialCategory =
  | 'donations'
  | 'tithes'
  | 'altar_needs'
  | 'maintenance'
  | 'activities'
  | 'charity'
  | 'utilities'
  | 'other';
export type PaymentMethod = 'cash' | 'bank_transfer' | 'check' | 'other';

export interface FinancialRecord {
  id: string;
  type: TransactionType;
  amount: number;
  category: FinancialCategory;
  description: string;
  date: string; // YYYY-MM-DD
  paymentMethod: PaymentMethod;
  receiptNumber?: string;
  donorPersonId?: string; // Link to central Person if known
  recordedByUserId: string;
  recordedByName: string;
  verified: boolean;
  verifiedBy?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

// --- Church Assets & Inventory ---
export type AssetCategory =
  | 'electronics'
  | 'audio_visual'
  | 'furniture'
  | 'altar_supplies'
  | 'books_curriculum'
  | 'maintenance_tools'
  | 'consumables'
  | 'other';

export type AssetCondition =
  | 'excellent'
  | 'good'
  | 'fair'
  | 'needs_maintenance'
  | 'damaged'
  | 'disposed';

export interface ChurchAsset {
  id: string;
  name: string;
  inventoryNumber: string; // e.g. AST-001
  category: AssetCategory;
  quantity: number;
  location: string;
  condition: AssetCondition;
  responsiblePersonName?: string;
  responsiblePersonId?: string;
  purchaseDate?: string;
  purchaseCost?: number;
  lastMaintenanceDate?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

// --- Administrative Documents & Tasks ---
export type DocumentCategory =
  | 'administrative'
  | 'minutes'
  | 'regulations'
  | 'official_letter'
  | 'certificate'
  | 'other';

export interface ChurchDocument {
  id: string;
  title: string;
  category: DocumentCategory;
  issueDate: string; // YYYY-MM-DD
  referenceNumber?: string;
  summary: string;
  relatedMinistryId?: string;
  recordedBy: string;
  createdAt: string;
}

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

export interface ChurchTask {
  id: string;
  title: string;
  description?: string;
  assignedToPersonId?: string;
  assignedToServantId?: string;
  assignedToName: string;
  dueDate: string; // YYYY-MM-DD
  priority: TaskPriority;
  status: TaskStatus;
  category: 'liturgy' | 'pastoral' | 'administrative' | 'maintenance' | 'event' | 'other';
  completedAt?: string;
  createdAt: string;
  createdBy: string;
}

