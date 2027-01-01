-- Defense-in-depth tenant isolation for tenant tables added since rls_identity.
-- Mirrors the existing rls_* migrations (app.current_school_id).
ALTER TABLE "Applicant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Applicant" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "Applicant";
CREATE POLICY tenant_isolation ON "Applicant"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "Applicant" TO mymakaranta_app;

ALTER TABLE "Period" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Period" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "Period";
CREATE POLICY tenant_isolation ON "Period"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "Period" TO mymakaranta_app;

ALTER TABLE "TimetableEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TimetableEntry" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "TimetableEntry";
CREATE POLICY tenant_isolation ON "TimetableEntry"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "TimetableEntry" TO mymakaranta_app;

ALTER TABLE "LessonPlan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LessonPlan" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "LessonPlan";
CREATE POLICY tenant_isolation ON "LessonPlan"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "LessonPlan" TO mymakaranta_app;

ALTER TABLE "DiscountScheme" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DiscountScheme" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "DiscountScheme";
CREATE POLICY tenant_isolation ON "DiscountScheme"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "DiscountScheme" TO mymakaranta_app;

ALTER TABLE "StudentDiscount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentDiscount" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "StudentDiscount";
CREATE POLICY tenant_isolation ON "StudentDiscount"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "StudentDiscount" TO mymakaranta_app;

ALTER TABLE "InvoiceDiscount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InvoiceDiscount" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "InvoiceDiscount";
CREATE POLICY tenant_isolation ON "InvoiceDiscount"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "InvoiceDiscount" TO mymakaranta_app;

ALTER TABLE "ScheduleInstallment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ScheduleInstallment" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "ScheduleInstallment";
CREATE POLICY tenant_isolation ON "ScheduleInstallment"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "ScheduleInstallment" TO mymakaranta_app;

ALTER TABLE "Installment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Installment" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "Installment";
CREATE POLICY tenant_isolation ON "Installment"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "Installment" TO mymakaranta_app;

ALTER TABLE "NotificationSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationSettings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "NotificationSettings";
CREATE POLICY tenant_isolation ON "NotificationSettings"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "NotificationSettings" TO mymakaranta_app;

ALTER TABLE "NotificationLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationLog" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "NotificationLog";
CREATE POLICY tenant_isolation ON "NotificationLog"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "NotificationLog" TO mymakaranta_app;

ALTER TABLE "NotificationPreference" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationPreference" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "NotificationPreference";
CREATE POLICY tenant_isolation ON "NotificationPreference"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "NotificationPreference" TO mymakaranta_app;

ALTER TABLE "MessageTemplate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MessageTemplate" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "MessageTemplate";
CREATE POLICY tenant_isolation ON "MessageTemplate"
  USING ("schoolId" = current_setting('app.current_school_id', true))
  WITH CHECK ("schoolId" = current_setting('app.current_school_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "MessageTemplate" TO mymakaranta_app;
