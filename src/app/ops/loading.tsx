export default function Loading() {
  return (
    <div role="status" className="flex flex-col gap-6">
      <div className="h-10 w-48 rounded-lg bg-muted" />
      <div className="h-28 rounded-xl bg-muted" />
      <div className="h-64 rounded-xl bg-muted" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}
