import { scanReceipt, imageMime } from "@/lib/ai/receiptScan";
import { getCategories } from "@/lib/db/expenses";
import { loadFolder } from "@/lib/expenseApi";
import { fail } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Groq takes base64 images up to 4 MB; the browser shrinks photos before sending.
const MAX_BYTES = 4 * 1024 * 1024;

// Per-user throttle shared with the other AI routes: 15 AI requests a minute.
const WINDOW_MS = 60_000;
const LIMIT = 15;
const hits = globalThis.__nexaAiHits ?? (globalThis.__nexaAiHits = new Map());
function throttled(userId) {
  const now = Date.now();
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(userId, recent);
  return recent.length > LIMIT;
}

/** Multipart form with "image": a receipt photo (JPEG / PNG / WebP). Answers the expense fields read from it. Saves nothing. */
export async function POST(request, { params }) {
  const ctx = await loadFolder(request, params, { admin: true }); // only folder admins add expenses
  if (ctx.error) return ctx.error;
  if (!process.env.GROQ_API_KEY) return fail("The AI receipt scanner is not configured (GROQ_API_KEY missing).", 503);
  if (throttled(ctx.user.id)) return fail("Too many AI requests. Wait a minute and try again.", 429);

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail("Invalid form.");
  }
  const entry = form.get("image");
  if (!entry || typeof entry === "string" || entry.size === 0) return fail("Choose a photo of the receipt.");
  if (entry.size > MAX_BYTES) return fail("The photo is too large to scan (max 4 MB).");
  const image = Buffer.from(await entry.arrayBuffer());
  const mime = imageMime(image);
  if (!mime) return fail("Only JPG, PNG or WebP photos can be scanned.");

  try {
    const result = await scanReceipt({ image, mime, categories: getCategories(ctx.folderId) });
    if (!result.isReceipt) return fail("This doesn't look like a bill or receipt. Try a clearer photo.", 422);
    return Response.json(result);
  } catch (err) {
    console.error("Receipt scan failed:", err);
    if (err.status === 429) return fail("The AI service is busy (rate limit). Try again shortly.", 429);
    if (err.status === 401) return fail("The Groq API key was rejected. Check GROQ_API_KEY.", 502);
    if (err.status === 400 || err.status === 404) return fail("The receipt-reading model is unavailable. Set GROQ_VISION_MODEL to a current Groq vision model.", 502);
    return fail("Couldn't read the receipt. Try a clearer, well-lit photo.", 502);
  }
}
