import { Health, Readiness, Snapshot } from "@sentinel/shared-types";
export const dynamic = "force-dynamic";
async function probe(path: string) {
  try {
    const res = await fetch(
      new URL(path, process.env.GATEWAY_URL ?? "http://127.0.0.1:8000"),
      { cache: "no-store", signal: AbortSignal.timeout(4200) },
    );
    return { code: res.status, body: await res.json() };
  } catch {
    return null;
  }
}
export async function GET() {
  const start = performance.now();
  const [live, ready] = await Promise.all([probe("/health"), probe("/ready")]);
  const api = live?.code === 200 && Health.safeParse(live.body).success;
  const status = Readiness.safeParse(ready?.body).data?.status;
  const database =
    status === "ready" && ready?.code === 200
      ? true
      : status === "unavailable" && ready?.code === 503
        ? false
        : null;
  return Response.json(
    Snapshot.parse({
      api,
      database,
      ms: Math.round(performance.now() - start),
      checked: Date.now(),
    }),
    { headers: { "Cache-Control": "no-store" } },
  );
}
