import type { Metadata } from "next";
import Link from "next/link";
import { logoutAction } from "@/lib/admin/auth";
import { isAdminConfigured, verifySession } from "@/lib/admin/session";
import { ADMIN } from "@/lib/copy/es-admin";
import { getInboxCounts } from "@/lib/recall/mailbox";

export const metadata: Metadata = {
  title: { absolute: ADMIN.appTitle },
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // La navegación (y el botón de cerrar sesión) solo se muestra con sesión válida.
  // La autorización real se exige en cada página/acción con requireAdmin().
  const authenticated = isAdminConfigured() && (await verifySession()) !== null;
  // Correos sin atender en la navegación (si falla la consulta, la navegación sigue funcionando).
  const { pending, unread } = authenticated ? await getInboxCounts().catch(() => ({ pending: 0, unread: 0 })) : { pending: 0, unread: 0 };
  return (
    <div className="min-h-dvh bg-paper-100 text-ink">
      <header className="border-b border-line bg-paper">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/admin" className="text-sm font-extrabold uppercase tracking-wider">
            {ADMIN.brand}
          </Link>
          {authenticated ? (
            <nav aria-label="Panel interno" className="flex flex-wrap items-center gap-1 text-sm">
              <NavLink href="/admin/mesa">{ADMIN.nav.mesa}</NavLink>
              <NavLink href="/admin/bandeja">
                {unread > 0 ? <NewMailIcon label={ADMIN.nav.unread(unread)} /> : null}
                {ADMIN.nav.inbox}
                {pending > 0 ? <span className="ml-1.5 rounded-sm bg-alert px-1.5 py-0.5 text-[11px] font-bold text-paper tabular-nums">{pending}</span> : null}
              </NavLink>
              <NavLink href="/admin">{ADMIN.nav.cases}</NavLink>
              <NavLink href="/admin/metricas">{ADMIN.nav.metrics}</NavLink>
              <NavLink href="/admin/consultas">{ADMIN.nav.lookups}</NavLink>
              <NavLink href="/admin/series">{ADMIN.nav.serials}</NavLink>
              <NavLink href="/admin/comunicaciones">{ADMIN.nav.comms}</NavLink>
              <NavLink href="/admin/rendiciones">{ADMIN.nav.expenses}</NavLink>
              <NavLink href="/admin/entrenamiento">{ADMIN.nav.training}</NavLink>
              <form action={logoutAction}>
                <button type="submit" className="rounded-sm px-3 py-1.5 font-semibold text-ink-500 hover:bg-paper-100 hover:text-ink">
                  {ADMIN.nav.logout}
                </button>
              </form>
            </nav>
          ) : null}
        </div>
      </header>
      <main className="px-4 py-5 sm:px-6">{children}</main>
    </div>
  );
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="rounded-sm px-3 py-1.5 font-semibold hover:bg-paper-100">
      {children}
    </Link>
  );
}

/** Sobre con punto: llegó al menos un correo que nadie ha abierto. */
function NewMailIcon({ label }: { label: string }) {
  return (
    <span role="img" aria-label={label} title={label} className="relative mr-1.5 inline-flex align-[-3px]">
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="2.5" y="4.5" width="15" height="11" rx="1.5" />
        <path d="m3 5.5 7 5.5 7-5.5" />
      </svg>
      <span className="absolute -right-1 -top-1 size-2 rounded-full bg-alert ring-2 ring-paper" />
    </span>
  );
}
