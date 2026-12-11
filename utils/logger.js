// File based error logger (CEP: error-log file writing).
const fs = require("fs");
const path = require("path");

const LOG_DIR = path.join(__dirname, "..", "logs");
const LOG_FILE = path.join(LOG_DIR, "error.log");

const timestamp = () =>
  new Date().toLocaleString("sv-SE", { timeZone: "Asia/Karachi" });

const write = (level, message, meta) => {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });

    const line =
      `${timestamp()} [${level}] ${message}` +
      (meta ? ` ${JSON.stringify(meta)}` : "") +
      "\n";

    fs.appendFile(LOG_FILE, line, () => {});
  } catch (error) {
    console.error("Logger failure:", error.message);
  }
};

const logError = (message, error, req) => {
  write("ERROR", message, {
    error: error?.message,
    stack: error?.stack?.split("\n").slice(0, 4).join(" | "),
    method: req?.method,
    url: req?.originalUrl,
    userId: req?.user?._id ? String(req.user._id) : undefined
  });
};

const logInfo = (message, meta) => write("INFO", message, meta);

module.exports = { logError, logInfo };
