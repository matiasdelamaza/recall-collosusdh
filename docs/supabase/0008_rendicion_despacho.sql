-- Migración 0008_rendicion_despacho para Supabase (proyecto recall-collosusdh): despacho del cuadro nuevo,
-- devolución del cuadro dañado, enlace personal del cliente al portal de su caso y rendición de gastos.
-- Aplicar a mano en el editor SQL de Supabase ANTES de desplegar el código que la usa
-- (en Vercel el build corre con SKIP_DB_MIGRATIONS=true). Es solo aditiva:
--   - crea los enums shipping_carrier, shipment_direction, expense_category, expense_claim_status y expense_item_status;
--   - crea las tablas case_shipments, case_portal_access, expense_claims y expense_items (con sus FK, UNIQUE, CHECK e índices);
--   - agrega recall_cases.frame_protector_enabled (boolean NOT NULL DEFAULT false). Importante: el esquema de Drizzle nombra
--     esta columna en cada select/insert de recall_cases, así que sin esta migración se rompen el registro y el panel.
-- Habilita RLS y da permisos al rol de la app (recall_app) en las 4 tablas nuevas, igual que el resto de las tablas,
-- y registra la migración en el journal de Drizzle (hash = sha256 de drizzle/0008_rendicion_despacho.sql,
-- created_at = "when" de la entrada 0008 de drizzle/meta/_journal.json); el insert no se repite si ya existe.
-- La columna nueva no requiere permisos: recall_app ya tiene permisos sobre la tabla recall_cases completa.
-- Verificación después de aplicarla:
--   select count(*) from information_schema.tables where table_schema = 'public'
--     and table_name in ('case_shipments', 'case_portal_access', 'expense_claims', 'expense_items');  -- debe dar 4
--   select column_default, is_nullable from information_schema.columns
--     where table_name = 'recall_cases' and column_name = 'frame_protector_enabled';                    -- false / NO
--   select tablename, policyname from pg_policies where policyname = 'recall_app_all'
--     and tablename in ('case_shipments', 'case_portal_access', 'expense_claims', 'expense_items');       -- 4 filas
--   select hash, created_at from drizzle.__drizzle_migrations order by created_at desc limit 1;           -- hash y created_at de abajo
begin;

CREATE TYPE "public"."expense_category" AS ENUM('FRAME_LABOR', 'SHIPPING', 'FRAME_PROTECTOR', 'OTHER');
CREATE TYPE "public"."expense_claim_status" AS ENUM('DRAFT', 'SUBMITTED', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'PAID');
CREATE TYPE "public"."expense_item_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "public"."shipment_direction" AS ENUM('OUTBOUND', 'RETURN');
CREATE TYPE "public"."shipping_carrier" AS ENUM('STARKEN', 'CHILEXPRESS', 'BLUE_EXPRESS', 'FEDEX', 'CORREOS_CHILE', 'OTHER');
CREATE TABLE "case_portal_access" (
	"case_id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_by" text NOT NULL,
	CONSTRAINT "case_portal_access_token_hash_unique" UNIQUE("token_hash")
);
CREATE TABLE "case_shipments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"direction" "shipment_direction" NOT NULL,
	"carrier" "shipping_carrier" NOT NULL,
	"carrier_other" text,
	"tracking_number" text NOT NULL,
	"shipped_at" date NOT NULL,
	"cost_clp" integer,
	"receipt_storage_key" text,
	"receipt_original_name" text,
	"receipt_mime_type" text,
	"receipt_size_bytes" integer,
	"registered_by" text NOT NULL,
	"received_at" timestamp with time zone,
	"received_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "case_shipments_cost_clp_check" CHECK ("case_shipments"."cost_clp" IS NULL OR "case_shipments"."cost_clp" >= 0),
	CONSTRAINT "case_shipments_carrier_other_check" CHECK ("case_shipments"."carrier" <> 'OTHER' OR "case_shipments"."carrier_other" IS NOT NULL)
);
CREATE TABLE "expense_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"status" "expense_claim_status" DEFAULT 'DRAFT' NOT NULL,
	"payee_name" text,
	"payee_rut" text,
	"bank_name" text,
	"bank_account_type" text,
	"bank_account_number" text,
	"payee_differs" boolean DEFAULT false NOT NULL,
	"customer_comment" text,
	"submitted_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" text,
	"review_note" text,
	"paid_at" timestamp with time zone,
	"paid_by" text,
	"payment_reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_claims_case_id_unique" UNIQUE("case_id")
);
CREATE TABLE "expense_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"category" "expense_category" NOT NULL,
	"amount_clp" integer NOT NULL,
	"description" text NOT NULL,
	"provider_name" text NOT NULL,
	"document_date" date NOT NULL,
	"carrier" "shipping_carrier",
	"carrier_other" text,
	"receipt_storage_key" text NOT NULL,
	"receipt_original_name" text NOT NULL,
	"receipt_mime_type" text NOT NULL,
	"receipt_size_bytes" integer NOT NULL,
	"receipt_in_customer_name" boolean NOT NULL,
	"shipment_id" uuid,
	"status" "expense_item_status" DEFAULT 'PENDING' NOT NULL,
	"approved_amount_clp" integer,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_items_amount_clp_check" CHECK ("expense_items"."amount_clp" > 0 AND "expense_items"."amount_clp" <= 5000000),
	CONSTRAINT "expense_items_approved_amount_clp_check" CHECK ("expense_items"."approved_amount_clp" IS NULL OR ("expense_items"."approved_amount_clp" >= 0 AND "expense_items"."approved_amount_clp" <= "expense_items"."amount_clp"))
);
ALTER TABLE "recall_cases" ADD COLUMN "frame_protector_enabled" boolean DEFAULT false NOT NULL;
ALTER TABLE "case_portal_access" ADD CONSTRAINT "case_portal_access_case_id_recall_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."recall_cases"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "case_shipments" ADD CONSTRAINT "case_shipments_case_id_recall_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."recall_cases"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "expense_claims" ADD CONSTRAINT "expense_claims_case_id_recall_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."recall_cases"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "expense_items" ADD CONSTRAINT "expense_items_claim_id_expense_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."expense_claims"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "expense_items" ADD CONSTRAINT "expense_items_shipment_id_case_shipments_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "public"."case_shipments"("id") ON DELETE set null ON UPDATE no action;
CREATE UNIQUE INDEX "case_shipments_case_id_direction_idx" ON "case_shipments" USING btree ("case_id","direction");
CREATE INDEX "expense_items_claim_id_idx" ON "expense_items" USING btree ("claim_id");
alter table public.case_shipments enable row level security;
grant select, insert, update, delete on public.case_shipments to recall_app;
create policy recall_app_all on public.case_shipments for all to recall_app using (true) with check (true);

alter table public.case_portal_access enable row level security;
grant select, insert, update, delete on public.case_portal_access to recall_app;
create policy recall_app_all on public.case_portal_access for all to recall_app using (true) with check (true);

alter table public.expense_claims enable row level security;
grant select, insert, update, delete on public.expense_claims to recall_app;
create policy recall_app_all on public.expense_claims for all to recall_app using (true) with check (true);

alter table public.expense_items enable row level security;
grant select, insert, update, delete on public.expense_items to recall_app;
create policy recall_app_all on public.expense_items for all to recall_app using (true) with check (true);

insert into drizzle.__drizzle_migrations (hash, created_at)
select '5a7f58e3de5625b92e99af405d5abf32235c74f849a76119f42c995d4f0aea22', 1796659283726
where not exists (
  select 1 from drizzle.__drizzle_migrations
  where hash = '5a7f58e3de5625b92e99af405d5abf32235c74f849a76119f42c995d4f0aea22'
);

commit;
