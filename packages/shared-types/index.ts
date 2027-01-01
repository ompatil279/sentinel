import { z } from "zod";
export const Health = z.object({ status: z.literal("ok") });
export const Readiness = z.object({ status: z.enum(["ready", "unavailable"]) });
export const Snapshot = z.object({
  api: z.boolean(),
  database: z.boolean().nullable(),
  ms: z.number().nonnegative(),
  checked: z.number(),
});
export type Snapshot = z.infer<typeof Snapshot>;
export const widgets = [
  "Posture",
  "Incidents",
  "Endpoints",
  "Risk",
  "Throughput",
  "Sources",
  "SLA",
] as const;
export type Widget = (typeof widgets)[number];
export const Summary = z.object({
  organization: z.string().uuid(),
  name: z.string(),
  window: z.enum(["1h", "24h", "7d"]),
  synthetic: z.literal(true),
  stored: z.boolean(),
  widgets: z.array(z.enum(widgets)),
  posture: z.number(),
  incidents: z.number(),
  endpoints: z.number(),
  monitored: z.number(),
  risk: z.number(),
  sla: z.number(),
  events: z.number(),
  trend: z.array(z.number()).length(30),
  as_of: z.string().datetime({ offset: true }),
  comparison: z
    .array(
      z.tuple([
        z.number().int().nonnegative(),
        z.number().int().nonnegative(),
        z.number().int().nonnegative(),
      ]),
    )
    .length(60),
  sources: z.record(z.string(), z.string()),
});
export type Summary = z.infer<typeof Summary>;
