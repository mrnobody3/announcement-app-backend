import { z } from "../zod.ts";

export const CATEGORIES = ["sale", "service", "job", "other"] as const;

const price = z.preprocess(
  (value) => (typeof value === "string" && value.trim() !== "" ? Number(value) : value),
  z.number().positive(),
);

export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(5).max(50),
  description: z.string().trim().min(10),
  price,
  category: z.enum(CATEGORIES),
});

export const updateAnnouncementSchema = createAnnouncementSchema.partial();

export const announcementIdSchema = z.object({
  id: z.coerce.number().int().positive().max(2147483647),
});

export const listAnnouncementsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  search: z.string().trim().optional(),
  sort: z.enum(["newest", "oldest"]).default("newest"),
});

export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;
export type UpdateAnnouncementInput = z.infer<typeof updateAnnouncementSchema>;
export type AnnouncementIdParams = z.infer<typeof announcementIdSchema>;
export type ListAnnouncementsQuery = z.infer<typeof listAnnouncementsQuerySchema>;
