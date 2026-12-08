import "dotenv/config";
import { unlink } from "node:fs/promises";
import { v2 as cloudinary } from "cloudinary";
import logger from "../logger.ts";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

const FOLDER = "announcements";

export async function removeLocalFile(path: string) {
  try {
    await unlink(path);
  } catch (err: any) {
    if (err?.code !== "ENOENT") {
      logger.warn({ err, path }, "Failed to delete temporary upload");
    }
  }
}

export async function uploadToCloudinary(localPath: string): Promise<string> {
  try {
    const result = await cloudinary.uploader.upload(localPath, {
      folder: FOLDER,
      resource_type: "image",
    });
    return result.secure_url;
  } finally {
    await removeLocalFile(localPath);
  }
}
