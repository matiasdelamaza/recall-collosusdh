import type { Metadata } from "next";
import { CasePortal } from "@/components/public/CasePortal";
import { SiteFooter } from "@/components/public/SiteFooter";
import { SiteHeader } from "@/components/public/SiteHeader";
import { Container } from "@/components/public/ui";
import { PORTAL } from "@/lib/copy/es-portal";

export const metadata: Metadata = {
  title: PORTAL.meta.title,
  description: PORTAL.meta.description,
  robots: { index: false, follow: false },
};

// Página personal: nunca se sirve estática ni se indexa.
export const dynamic = "force-dynamic";

export default function MiCasoPage() {
  const updated = new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "America/Santiago" }).format(new Date());
  return (
    <>
      <SiteHeader />
      <main id="contenido" className="py-10 sm:py-14">
        <Container>
          <h1 className="headline mb-8 text-[32px] text-ink sm:text-[44px]">{PORTAL.pageTitle}</h1>
          <CasePortal />
          <p className="mt-8">
            <a href="/" className="text-[15px] font-semibold underline underline-offset-4">
              {PORTAL.backHome}
            </a>
          </p>
        </Container>
      </main>
      <SiteFooter lastUpdated={updated} />
    </>
  );
}
