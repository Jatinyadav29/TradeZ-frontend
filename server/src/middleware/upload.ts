import multer from "multer";
import { AppError } from "../lib/errors.js";

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

export const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok = /\.(csv|txt)$/i.test(file.originalname) || /csv|text\/plain/.test(file.mimetype);
    if (ok) cb(null, true);
    else cb(AppError.badRequest("Only .csv files are accepted"));
  },
}).single("file");
