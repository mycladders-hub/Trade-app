import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  doublePrecision,
  date,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const orgId = () =>
  text("org_id")
    .notNull()
    .references(() => organisations.id, { onDelete: "cascade" });

/** A customer business. Everything else belongs to one. */
export const organisations = pgTable("organisations", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  timezone: text("timezone").notNull().default("Australia/Brisbane"),
  // Subscription
  plan: text("plan").notNull().default("trial"), // trial | starter | pro
  subscriptionStatus: text("subscription_status").notNull().default("trialing"),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  // Clock-on rules
  geofenceMetres: integer("geofence_metres").notNull().default(300),
  lateGraceMinutes: integer("late_grace_minutes").notNull().default(5),
  requirePhotoOnClockOn: boolean("require_photo_on_clock_on").notNull().default(false),
  requireSwmsSignoff: boolean("require_swms_signoff").notNull().default(true),
  smokoMinutes: integer("smoko_minutes").notNull().default(30),
  // AI: the customer's own Anthropic API key, encrypted at rest.
  anthropicKeyEnc: text("anthropic_key_enc"),
  createdAt: createdAt(),
});

/** Anyone who logs in: office staff (email + password) and crew (PIN). */
export const users = pgTable(
  "users",
  {
    id: id(),
    orgId: orgId(),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    passwordHash: text("password_hash"),
    pinHash: text("pin_hash"),
    role: text("role").notNull().default("crew"), // owner | admin | supervisor | crew
    active: boolean("active").notNull().default(true),
    payRateCents: integer("pay_rate_cents"),
    xeroEmployeeId: text("xero_employee_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email), index("users_org_idx").on(t.orgId)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    orgId: orgId(),
    number: text("number").notNull(),
    name: text("name").notNull(),
    address: text("address"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    status: text("status").notNull().default("active"), // quote | active | complete | archived
    workType: text("work_type"),
    source: text("source"), // servicem8 | sheets | manual
    externalId: text("external_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("jobs_org_number_uq").on(t.orgId, t.number)],
);

/** Who is booked on which job, by date and start time. */
export const scheduleEntries = pgTable(
  "schedule_entries",
  {
    id: id(),
    orgId: orgId(),
    date: date("date").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    startTime: text("start_time"), // "06:30"
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [index("schedule_org_date_idx").on(t.orgId, t.date)],
);

/** Every clock on, smoko, switch and clock-off tap. Hours are derived from these. */
export const timeEvents = pgTable(
  "time_events",
  {
    id: id(),
    orgId: orgId(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "set null" }),
    type: text("type").notNull(), // clock_on | smoko_start | smoko_end | switch | clock_off
    at: timestamp("at", { withTimezone: true }).notNull(),
    workDate: date("work_date").notNull(), // local date in the org's timezone
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    accuracyM: integer("accuracy_m"),
    distanceM: integer("distance_m"),
    locationFlag: text("location_flag"), // on_site | off_site | no_gps | no_job_location
    reason: text("reason"),
    comment: text("comment"),
    lateMinutes: integer("late_minutes"),
    photo: text("photo"), // path under /uploads
    blowOff: boolean("blow_off"),
    cleanUp: boolean("clean_up"),
    cleanUpPhoto: text("clean_up_photo"),
    loggedById: text("logged_by_id").references(() => users.id, { onDelete: "set null" }),
    enteredLater: boolean("entered_later").notNull().default(false),
    verifiedById: text("verified_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("events_org_date_idx").on(t.orgId, t.workDate),
    index("events_user_date_idx").on(t.userId, t.workDate),
  ],
);

/** Office approval of one person's day, and whether it has gone to payroll. */
export const timesheetApprovals = pgTable(
  "timesheet_approvals",
  {
    id: id(),
    orgId: orgId(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workDate: date("work_date").notNull(),
    status: text("status").notNull().default("approved"), // approved | queried
    note: text("note"),
    approvedById: text("approved_by_id").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }).notNull().defaultNow(),
    exportedAt: timestamp("exported_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("approval_user_date_uq").on(t.userId, t.workDate)],
);

/** Sick days, leave and early-finish requests. */
export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: id(),
    orgId: orgId(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // sick | annual_leave | early_finish | late_start | other
    date: date("date").notNull(),
    endDate: date("end_date"),
    time: text("time"),
    reason: text("reason"),
    status: text("status").notNull().default("pending"), // pending | approved | declined
    decidedById: text("decided_by_id").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("requests_org_idx").on(t.orgId, t.status)],
);

/** Safe Work Method Statements. Either for one job, or a default for a work type. */
export const swms = pgTable("swms", {
  id: id(),
  orgId: orgId(),
  jobId: text("job_id").references(() => jobs.id, { onDelete: "cascade" }),
  workType: text("work_type"),
  title: text("title").notNull(),
  version: integer("version").notNull().default(1),
  content: text("content"), // markdown
  link: text("link"),
  aiDrafted: boolean("ai_drafted").notNull().default(false),
  createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const swmsSignoffs = pgTable(
  "swms_signoffs",
  {
    id: id(),
    orgId: orgId(),
    swmsId: text("swms_id")
      .notNull()
      .references(() => swms.id, { onDelete: "cascade" }),
    swmsVersion: integer("swms_version").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    signedAs: text("signed_as").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("signoffs_user_job_idx").on(t.userId, t.jobId)],
);

/** Things the office should look at: off-site clock-ons, late starts, missed clock-offs. */
export const alerts = pgTable(
  "alerts",
  {
    id: id(),
    orgId: orgId(),
    workDate: date("work_date").notNull(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "set null" }),
    type: text("type").notNull(), // off_site | late | no_clock_off | no_gps | request
    details: text("details"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedById: text("resolved_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("alerts_org_open_idx").on(t.orgId, t.resolvedAt)],
);

/** Injuries, near misses, damage and hazards reported from site. */
export const incidents = pgTable(
  "incidents",
  {
    id: id(),
    orgId: orgId(),
    reportedById: text("reported_by_id").references(() => users.id, { onDelete: "set null" }),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "set null" }),
    type: text("type").notNull(), // injury | near_miss | property_damage | hazard | other
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    workDate: date("work_date").notNull(), // local date it happened
    peopleInvolved: text("people_involved"),
    treatment: text("treatment"), // none | first_aid | doctor | hospital (injuries)
    description: text("description").notNull(),
    actionTaken: text("action_taken"),
    witnesses: text("witnesses"),
    photo: text("photo"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    status: text("status").notNull().default("open"), // open | investigating | closed
    officeNotes: text("office_notes"),
    regulatorNotifiedAt: timestamp("regulator_notified_at", { withTimezone: true }),
    closedById: text("closed_by_id").references(() => users.id, { onDelete: "set null" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("incidents_org_status_idx").on(t.orgId, t.status)],
);

/** Licences and tickets a person holds (white card, working at heights...). */
export const tickets = pgTable(
  "tickets",
  {
    id: id(),
    orgId: orgId(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // see TICKET_KINDS in src/lib/safety.ts
    name: text("name"), // for kind "other"
    number: text("number"),
    expiresOn: date("expires_on"), // null = doesn't expire (e.g. white card)
    photo: text("photo"),
    verifiedById: text("verified_by_id").references(() => users.id, { onDelete: "set null" }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("tickets_org_idx").on(t.orgId), index("tickets_user_idx").on(t.userId)],
);

/** OAuth tokens / API keys for Xero, ServiceM8 and others. Secrets encrypted at rest. */
export const integrations = pgTable(
  "integrations",
  {
    id: id(),
    orgId: orgId(),
    provider: text("provider").notNull(), // xero | servicem8
    secretEnc: text("secret_enc"), // JSON of tokens / key, encrypted
    tenantId: text("tenant_id"),
    tenantName: text("tenant_name"),
    settings: jsonb("settings").$type<Record<string, string>>().default({}),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("integration_org_provider_uq").on(t.orgId, t.provider)],
);

export type Organisation = typeof organisations.$inferSelect;
export type User = typeof users.$inferSelect;
export type Job = typeof jobs.$inferSelect;
export type TimeEvent = typeof timeEvents.$inferSelect;
export type Incident = typeof incidents.$inferSelect;
export type Ticket = typeof tickets.$inferSelect;
