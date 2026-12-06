// Reads a receipt / bill photo with a Groq vision model and returns the fields of an expense.
// The model only reads the picture; nothing is saved here (the form saves the expense and the photo).
import { istDate } from "@/lib/dates";
import { DATE_RE } from "@/lib/constants";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
// Groq vision models, tried in order (GROQ_VISION_MODEL first) until one exists on the account.
const VISION_MODELS = () =>
  [...new Set([process.env.GROQ_VISION_MODEL, "qwen/qwen3.8-27b", "meta-llama/llama-4-scout-17b-16e-instruct", "meta-llama/llama-4-maverick-17b-128e-instruct"].filter(Boolean))];
let workingModel = null; // remembered after the first success

/** The image type from its first bytes (the browser's claim is not trusted). */
export function imageMime(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

function prompt(categories, today) {
  return `You read photos of Indian receipts, bills and invoices for an expense tracker. Today is ${today}.
Return ONLY a JSON object with these keys:
{
  "is_receipt": boolean,            // false if the picture is not a bill/receipt/invoice/payment screenshot
  "vendor": string | null,          // shop, company or payee name
  "title": string,                  // short expense title, e.g. "Fuel – Indian Oil", "Team lunch – Haldiram's", "Printing – flyers"
  "amount": number | null,          // the FINAL total actually paid (grand total incl. GST, after discounts), in rupees, no commas
  "date": "YYYY-MM-DD" | null,      // the bill date; Indian bills write DD/MM/YYYY. null if not visible
  "category": string | null,        // exactly one of: ${categories.length ? categories.map((c) => JSON.stringify(c)).join(", ") : "(none, use null)"}; null if none fits
  "items": [string],                // up to 6 main line items, e.g. "Petrol 5.2 L – ₹520"
  "payment_mode": string | null,    // UPI / card / cash / bank, if printed
  "bill_number": string | null,
  "gst": number | null,             // total GST/tax amount, if printed
  "confidence": "high" | "medium" | "low"
}
Do not guess an amount you cannot read: use null. Never include any text outside the JSON.`;
}

/** First {...} block of a reply, parsed. */
function parseJson(text) {
  const match = String(text ?? "").match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

/**
 * image: Buffer, mime: "image/jpeg" | "image/png" | "image/webp", categories: [{ id, name }].
 * Returns { isReceipt, title, amount, date, categoryId, notes, vendor, confidence }.
 */
export async function scanReceipt({ image, mime, categories }) {
  const today = istDate();
  const body = (model) =>
    JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 800,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt(categories.map((c) => c.name), today) },
            { type: "image_url", image_url: { url: `data:${mime};base64,${image.toString("base64")}` } },
          ],
        },
      ],
    });

  let data = null;
  let lastError = null;
  for (const model of workingModel ? [workingModel] : VISION_MODELS()) {
    const response = await fetch(GROQ_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: body(model),
    });
    const json = await response.json().catch(() => null);
    if (response.ok) {
      workingModel = model;
      data = json;
      break;
    }
    lastError = new Error(json?.error?.message || `Groq request failed (${response.status}).`);
    lastError.status = response.status;
    // A retired or unknown model (or one that can't take images): try the next one. Anything else is final.
    const modelProblem = response.status === 404 || json?.error?.code === "model_not_found" || /model|image/i.test(json?.error?.message ?? "");
    if (!modelProblem || response.status === 401 || response.status === 429) throw lastError;
    if (workingModel) workingModel = null;
  }
  if (!data) throw lastError ?? new Error("No vision model available.");
  const raw = parseJson(data?.choices?.[0]?.message?.content);
  if (!raw) throw new Error("The model did not return readable JSON.");

  const amount = Number(String(raw.amount ?? "").replace(/[^\d.]/g, ""));
  const date = typeof raw.date === "string" && DATE_RE.test(raw.date) && raw.date <= today ? raw.date : null;
  const wanted = String(raw.category ?? "").trim().toLowerCase();
  const category = wanted ? categories.find((c) => c.name.toLowerCase() === wanted) ?? categories.find((c) => c.name.toLowerCase().includes(wanted)) : null;
  const clean = (value, max) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

  const notes = [
    clean(raw.vendor, 80) && `Vendor: ${clean(raw.vendor, 80)}`,
    clean(raw.bill_number, 40) && `Bill no: ${clean(raw.bill_number, 40)}`,
    clean(raw.payment_mode, 20) && `Paid via: ${clean(raw.payment_mode, 20)}`,
    Number(raw.gst) > 0 && `GST: ₹${Number(raw.gst).toLocaleString("en-IN")}`,
    Array.isArray(raw.items) && raw.items.length && `Items:\n${raw.items.slice(0, 6).map((item) => `• ${String(item).slice(0, 80)}`).join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    isReceipt: raw.is_receipt !== false,
    title: clean(raw.title, 120) ?? (clean(raw.vendor, 80) ? `Bill – ${clean(raw.vendor, 80)}` : null),
    amount: Number.isFinite(amount) && amount > 0 && amount < 1e10 ? Math.round(amount * 100) / 100 : null,
    date,
    categoryId: category?.id ?? null,
    vendor: clean(raw.vendor, 80),
    notes: notes ? notes.slice(0, 1000) : null,
    confidence: ["high", "medium", "low"].includes(raw.confidence) ? raw.confidence : "medium",
  };
}
