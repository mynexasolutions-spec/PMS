import { getExpenseReceipt, getPaymentProof } from "@/lib/db/expenses";
import { loadFolder } from "@/lib/expenseApi";
import { fail } from "@/lib/http";
import { INLINE_IMAGE_TYPES, readFile } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ?expenseId= downloads an expense receipt, ?paymentId= a payment proof; images may be shown inline with &inline=1. Members see only their projects' files. */
export async function GET(request, { params }) {
  const ctx = await loadFolder(request, params);
  if (ctx.error) return ctx.error;
  const url = new URL(request.url);
  const receipt = url.searchParams.has("paymentId")
    ? getPaymentProof(ctx.folderId, Number(url.searchParams.get("paymentId")))
    : getExpenseReceipt(ctx.folderId, Number(url.searchParams.get("expenseId")));
  if (!receipt?.stored || (!ctx.isAdmin && receipt.onboardedBy !== ctx.user.id)) return fail("Receipt not found.", 404);

  let data;
  try {
    data = readFile(receipt.stored);
  } catch {
    return fail("The file is missing from the server.", 404);
  }
  const inline = url.searchParams.get("inline") === "1" && INLINE_IMAGE_TYPES.has(receipt.mime);
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": receipt.mime,
      "Content-Length": String(data.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(receipt.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
