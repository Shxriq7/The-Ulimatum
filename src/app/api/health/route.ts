export function GET() {
  return Response.json({ ok: true, service: "the-ultimatum", time: new Date().toISOString() });
}
