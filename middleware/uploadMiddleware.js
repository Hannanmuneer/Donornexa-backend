
const multer = require("multer");
const path = require("path");
const fs = require("fs");

// Common storage
const UPLOADS_DIR = path.join("/tmp", "uploads");
// const UPLOADS_DIR = path.join(__dirname, "../uploads");

// Automatically create uploads folder if it does not exist
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Dynamic import: compatible with CommonJS + ESM file-type
const getFileTypeFromFile = async (filePath) => {
  const { fileTypeFromFile } = await import("file-type");
  return fileTypeFromFile(filePath);
};

// Common storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    fs.mkdir(UPLOADS_DIR, { recursive: true }, (error) => {
      if (error) return cb(error);
      cb(null, UPLOADS_DIR);
    });
  },

  filename: (req, file, cb) => {
    const uniqueName =
      Date.now() +
      "-" +
      Math.round(Math.random() * 1e9) +
      path.extname(file.originalname).toLowerCase();

    cb(null, uniqueName);
  }
});

// Donor Photo Filter
const imageFileFilter = (req, file, cb) => {
  const allowedExtensions = [".jpg", ".jpeg", ".jfif", ".png"];
  const extension = path.extname(file.originalname).toLowerCase();

  const allowedMimeTypes = [
    "image/jpeg",
    "image/png",
    "application/octet-stream"
  ];

  if (!allowedExtensions.includes(extension)) {
    return cb(
      new Error("Only JPG, JPEG, JFIF and PNG images are allowed")
    );
  }

  if (!allowedMimeTypes.includes(file.mimetype)) {
    return cb(new Error("Invalid image MIME type"));
  }

  cb(null, true);
};

// Donor Photo Upload
const upload = multer({
  storage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: 2 * 1024 * 1024
  }
});

// Verify Donor Photo Content
const verifyImageContent = async (req, res, next) => {
  if (!req.file) {
    return next();
  }

  try {
    const detectedType = await getFileTypeFromFile(req.file.path);
    const allowedTypes = ["image/jpeg", "image/png"];

    if (!detectedType || !allowedTypes.includes(detectedType.mime)) {
      fs.unlink(req.file.path, () => {});

      return res.status(400).json({
        success: false,
        message:
          "Invalid image content. Upload a valid JPG, JPEG, JFIF or PNG image."
      });
    }

    next();
  } catch (error) {
    fs.unlink(req.file.path, () => {});

    return res.status(400).json({
      success: false,
      message: "Unable to verify image file"
    });
  }
};

// Hospital Licence PDF Filter
const pdfFileFilter = (req, file, cb) => {
  const extension = path.extname(file.originalname).toLowerCase();

  if (extension !== ".pdf") {
    return cb(new Error("Only PDF files are allowed"));
  }

  if (file.mimetype !== "application/pdf") {
    return cb(new Error("Invalid PDF MIME type"));
  }

  cb(null, true);
};

// Hospital Licence Upload
const uploadLicence = multer({
  storage,
  fileFilter: pdfFileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024
  }
});

// Verify Actual PDF Content
const verifyPdfContent = async (req, res, next) => {
  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: "Hospital licence PDF is required"
    });
  }

  try {
    const detectedType = await getFileTypeFromFile(req.file.path);

    if (!detectedType || detectedType.mime !== "application/pdf") {
      fs.unlink(req.file.path, () => {});

      return res.status(400).json({
        success: false,
        message: "Invalid PDF content. Upload a valid PDF file."
      });
    }

    next();
  } catch (error) {
    fs.unlink(req.file.path, () => {});

    return res.status(400).json({
      success: false,
      message: "Unable to verify PDF file"
    });
  }
};

module.exports = {
  upload,
  verifyImageContent,
  uploadLicence,
  verifyPdfContent
};
