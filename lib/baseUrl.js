// The public address of the site, for links that go out in e-mails.
// Set APP_URL (e.g. https://pms.example.com) in production: links built from request headers can be pointed at
// another domain by whoever sends the request, which would hand them the token inside the link.
export function getBaseUrl(request) {
  const configured = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;

  // Fallback for local development only. X-Forwarded-Host is never trusted.
  const host = request.headers.get("host") || "localhost:3000";
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  if (!local && process.env.NODE_ENV === "production") {
    console.warn("[nexa] APP_URL is not set: e-mail links are built from the Host header. Set APP_URL in production.");
  }
  return `${local ? "http" : "https"}://${host}`;
}
