import type { Request, Response } from "express";
import prisma from "../../prisma/client.ts";
import logger from "../logger.ts";
import { uploadToCloudinary } from "../utils/cloudinary.ts";
import type { Prisma } from "../../generated/prisma/client.ts";
import type {
  AnnouncementIdParams,
  CreateAnnouncementInput,
  ListAnnouncementsQuery,
  UpdateAnnouncementInput,
} from "../validators/announcements.validator.ts";

export const PER_PAGE = 10;

// Public author data: never includes password
const authorSelect = {
  id: true,
  username: true,
  email: true,
  name: true,
} as const;

const withAuthor = { user: { select: authorSelect } } as const;

export async function listAnnouncements(req: Request, res: Response) {
  const { page, search, sort } = req.query as unknown as ListAnnouncementsQuery;

  const where: Prisma.AnnouncementWhereInput = search
    ? { title: { contains: search, mode: "insensitive" } }
    : {};
  const orderBy: Prisma.AnnouncementOrderByWithRelationInput = {
    createdAt: sort === "oldest" ? "asc" : "desc",
  };

  const [data, total] = await prisma.$transaction([
    prisma.announcement.findMany({
      where,
      orderBy,
      skip: (page - 1) * PER_PAGE,
      take: PER_PAGE,
      include: withAuthor,
    }),
    prisma.announcement.count({ where }),
  ]);

  res.status(200).json({
    data,
    pagination: {
      total,
      page,
      totalPages: Math.ceil(total / PER_PAGE),
      perPage: PER_PAGE,
    },
  });
}

export async function getAnnouncement(req: Request, res: Response) {
  const { id } = req.params as unknown as AnnouncementIdParams;

  const announcement = await prisma.announcement.findUnique({
    where: { id },
    include: withAuthor,
  });
  if (!announcement) {
    return res.status(404).json({ error: "Announcement not found" });
  }
  res.status(200).json(announcement);
}

async function uploadRequestImage(req: Request): Promise<string | undefined> {
  if (!req.file) return undefined;

  const imageUrl = await uploadToCloudinary(req.file.path);
  logger.info(
    { userId: req.user!.sub, imageUrl, size: req.file.size },
    "Announcement image uploaded to Cloudinary",
  );
  return imageUrl;
}

export async function createAnnouncement(req: Request, res: Response) {
  const body = req.body as CreateAnnouncementInput;
  const imageUrl = await uploadRequestImage(req);

  const announcement = await prisma.announcement.create({
    data: { ...body, imageUrl, userId: req.user!.sub },
    include: withAuthor,
  });
  logger.info(
    { announcementId: announcement.id, userId: announcement.userId, hasImage: !!imageUrl },
    "Announcement created",
  );
  res.status(201).json(announcement);
}

export async function updateAnnouncement(req: Request, res: Response) {
  const { id } = req.params as unknown as AnnouncementIdParams;
  const body = req.body as UpdateAnnouncementInput;

  if (Object.keys(body).length === 0 && !req.file) {
    return res.status(400).json({
      error: "Validation failed",
      details: {
        body: [{ path: "", message: "At least one field or an image must be provided" }],
      },
    });
  }

  const existing = await prisma.announcement.findUnique({
    where: { id },
    select: { userId: true },
  });
  if (!existing) {
    return res.status(404).json({ error: "Announcement not found" });
  }
  if (existing.userId !== req.user!.sub) {
    return res.status(403).json({ error: "Access denied" });
  }

  const imageUrl = await uploadRequestImage(req);

  const announcement = await prisma.announcement.update({
    where: { id },
    data: imageUrl ? { ...body, imageUrl } : body,
    include: withAuthor,
  });
  logger.info({ announcementId: id, userId: req.user!.sub }, "Announcement updated");
  res.status(200).json(announcement);
}

export async function deleteAnnouncement(req: Request, res: Response) {
  const { id } = req.params as unknown as AnnouncementIdParams;

  const existing = await prisma.announcement.findUnique({
    where: { id },
    select: { userId: true },
  });
  if (!existing) {
    return res.status(404).json({ error: "Announcement not found" });
  }
  if (existing.userId !== req.user!.sub) {
    return res.status(403).json({ error: "Access denied" });
  }

  await prisma.announcement.delete({ where: { id } });
  logger.info({ announcementId: id, userId: req.user!.sub }, "Announcement deleted");
  res.status(204).end();
}
