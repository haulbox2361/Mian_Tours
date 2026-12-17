import { connection } from "next/server";
import { AppError } from "@/lib/errors";
import { getAdminActor } from "@/server/admin/guard";
import { exportInquiriesCsv, parseInquiryFilters } from "@/server/admin/inquiry-admin";

export async function GET(request: Request) {
  await connection(); // always run per request, never prerendered at build time
  try {
    const actor = await getAdminActor();
    const filters = parseInquiryFilters(Object.fromEntries(new URL(request.url).searchParams));
    const { csv } = await exportInquiriesCsv(actor, filters);
    return new Response(`\uFEFF${csv}`, { headers: {
      "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="inquiries-${new Date().toISOString().slice(0, 10)}.csv"`,
    } });
  } catch (err) {
    if (err instanceof AppError) return new Response(err.message, { status: err.code === "UNAUTHENTICATED" ? 401 : err.code === "FORBIDDEN" ? 403 : 400 });
    console.error("[admin] inquiry export failed", err);
    return new Response("Export failed.", { status: 500 });
  }
}
