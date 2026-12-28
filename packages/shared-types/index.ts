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
