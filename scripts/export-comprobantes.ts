/**
 * Paquete para rendir a Polygon: descarga todos los comprobantes (gastos de los clientes y despachos)
 * en carpetas por caso y escribe el informe Excel en la misma carpeta.
 *
 *   npm run reporte:comprobantes -- --out ./polygon
 *
 * Estructura: <carpeta>/{caseId}/gasto-{n}-{categoria}{ext}, <carpeta>/{caseId}/despacho-{ida|vuelta}{ext}
 * y <carpeta>/informe-polygon-recall-collosus-dh-AAAA-MM-DD.xlsx. Los nombres coinciden con las hojas
 * Gastos y Despachos del informe. No incluye datos bancarios.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "./_env";
import { buildPolygonReport, listReceiptFilesForPackage, polygonReportToXlsx } from "../src/lib/recall/polygon-report";
import { getStorage } from "../src/lib/storage";

/** Acepta `--out <carpeta>` y `--out=<carpeta>`. */
function outDirFromArgs(argv: string[]): string | null {
  const { flags } = parseArgs(argv);
  if (typeof flags.out === "string" && flags.out.trim()) return flags.out.trim();
  const i = argv.indexOf("--out");
  const next = i >= 0 ? argv[i + 1] : undefined;
  return next && !next.startsWith("--") ? next : null;
}

async function main() {
  const out = outDirFromArgs(process.argv.slice(2));
  if (!out) {
    console.error("Uso: npm run reporte:comprobantes -- --out <carpeta>");
    process.exit(2);
  }
  const root = path.resolve(out);
  await fs.mkdir(root, { recursive: true });

  const files = await listReceiptFilesForPackage();
  console.log(`Descargando ${files.length} comprobante(s) a ${root} …`);

  const storage = getStorage();
  const missing: { path: string; reason: string }[] = [];
  let saved = 0;
  for (const f of files) {
    const target = path.resolve(root, f.path);
    if (!target.startsWith(root + path.sep)) {
      missing.push({ path: f.path, reason: "ruta inválida" });
      continue;
    }
    try {
      const obj = await storage.get(f.storageKey);
      if (!obj) {
        missing.push({ path: f.path, reason: "no existe en el almacenamiento" });
        continue;
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, obj.data);
      saved++;
    } catch (err) {
      missing.push({ path: f.path, reason: err instanceof Error ? err.message : String(err) });
    }
  }

  const report = await buildPolygonReport(new Date());
  const reportPath = path.join(root, report.filename);
  await fs.writeFile(reportPath, polygonReportToXlsx(report));

  console.log("");
  console.log(`Resultado: ${missing.length === 0 ? "OK" : "CON FALTANTES"}`);
  console.log(`  Comprobantes esperados:  ${files.length}`);
  console.log(`  Comprobantes guardados:  ${saved}`);
  console.log(`  Comprobantes faltantes:  ${missing.length}`);
  console.log(`  Informe:                 ${reportPath}`);
  if (missing.length > 0) {
    console.log("");
    console.log("Faltantes:");
    for (const m of missing) console.log(`  ${m.path}: ${m.reason}`);
  }
  process.exit(missing.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("Error al generar el paquete de comprobantes:", err instanceof Error ? err.message : err);
  process.exit(1);
});
