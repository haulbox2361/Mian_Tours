import { connection } from "next/server";
import { AppError } from "@/lib/errors";
import { getAdminActor } from "@/server/admin/guard";
import { getQuotationPdf } from "@/server/admin/quotation-pdf";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection(); // always run per request, never prerendered at build time
  try {
    const { id } = await params;
    const actor = await getAdminActor();
    const { bytes, filename } = await getQuotationPdf(actor, id);
    return new Response(Buffer.from(bytes), { headers: {
      "Content-Type": "application/pdf", "Cache-Control": "no-store", "X-Robots-Tag": "noindex",
      "Content-Disposition": `inline; filename="${filename.replace(/[^\w.-]/g, "_")}"`,
    } });
  } catch (err) {
    if (err instanceof AppError) return new Response(err.message, { status: err.code === "UNAUTHENTICATED" ? 401 : err.code === "FORBIDDEN" ? 403 : err.code === "NOT_FOUND" ? 404 : 400 });
    console.error("[admin] quotation pdf failed", err);
    return new Response("Could not create the PDF.", { status: 500 });
  }
}
