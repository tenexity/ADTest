-- Row-level security for hard per-tenant isolation (PRD §8).
--
-- Every request runs inside a transaction that first sets the tenant:
--     SET LOCAL app.tenant_id = '<uuid>';
-- Then these policies transparently scope every read/write to that tenant. A
-- missing or wrong GUC yields zero rows — isolation fails closed, not open.
--
-- The application connects as a NON-superuser role (BYPASSRLS off) so the
-- policies are always enforced. Background workers set app.tenant_id per job.

CREATE OR REPLACE FUNCTION app_current_tenant() RETURNS uuid
  LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

-- 1) Tables that carry tenant_id directly: enable + force RLS and attach the
--    straightforward column policy.
DO $$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'branches', 'users', 'vendors',
    'purchase_orders', 'carrier_accounts', 'mailboxes', 'email_messages',
    'tracking_extractions', 'shipments', 'packages', 'scan_events',
    'carrier_poll_log', 'po_matches', 'match_feedback', 'review_queue',
    'watch_list', 'notifications', 'erp_sync_runs', 'audit_log'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', t);
    EXECUTE format($p$
      CREATE POLICY tenant_isolation ON %I
        USING (tenant_id = app_current_tenant())
        WITH CHECK (tenant_id = app_current_tenant());
    $p$, t);
  END LOOP;
END $$;

-- 2) Child tables without their own tenant_id inherit isolation through their
--    FK parent via an EXISTS policy.
ALTER TABLE vendor_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_domains FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vendor_domains
  USING (EXISTS (SELECT 1 FROM vendors v
                 WHERE v.id = vendor_domains.vendor_id AND v.tenant_id = app_current_tenant()))
  WITH CHECK (EXISTS (SELECT 1 FROM vendors v
                 WHERE v.id = vendor_domains.vendor_id AND v.tenant_id = app_current_tenant()));

ALTER TABLE vendor_origins ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_origins FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vendor_origins
  USING (EXISTS (SELECT 1 FROM vendors v
                 WHERE v.id = vendor_origins.vendor_id AND v.tenant_id = app_current_tenant()))
  WITH CHECK (EXISTS (SELECT 1 FROM vendors v
                 WHERE v.id = vendor_origins.vendor_id AND v.tenant_id = app_current_tenant()));
ALTER TABLE po_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE po_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON po_lines
  USING (EXISTS (SELECT 1 FROM purchase_orders p
                 WHERE p.id = po_lines.po_id AND p.tenant_id = app_current_tenant()))
  WITH CHECK (EXISTS (SELECT 1 FROM purchase_orders p
                 WHERE p.id = po_lines.po_id AND p.tenant_id = app_current_tenant()));

ALTER TABLE email_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_attachments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON email_attachments
  USING (EXISTS (SELECT 1 FROM email_messages m
                 WHERE m.id = email_attachments.message_id AND m.tenant_id = app_current_tenant()))
  WITH CHECK (EXISTS (SELECT 1 FROM email_messages m
                 WHERE m.id = email_attachments.message_id AND m.tenant_id = app_current_tenant()));

ALTER TABLE user_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_branches FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON user_branches
  USING (EXISTS (SELECT 1 FROM users u
                 WHERE u.id = user_branches.user_id AND u.tenant_id = app_current_tenant()))
  WITH CHECK (EXISTS (SELECT 1 FROM users u
                 WHERE u.id = user_branches.user_id AND u.tenant_id = app_current_tenant()));
