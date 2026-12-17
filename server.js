// Application timezone (CEP: Asia/Karachi). MongoDB stores dates in UTC.
process.env.TZ = "Asia/Karachi";

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const connectDB = require("./config/db");
const sanitizeInput = require("./middleware/sanitizeMiddleware");
const { logError } = require("./utils/logger");

const authRoutes = require("./routes/authRoutes");
const donorRoutes = require("./routes/donorRoutes");
const hospitalRoutes = require("./routes/hospitalRoutes");
const adminRoutes = require("./routes/adminRoutes");
const bloodRequestRoutes = require("./routes/bloodRequestRoutes");
const requestMatchRoutes = require("./routes/requestMatchRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const donationRoutes = require("./routes/donationRoutes");
const inventoryRoutes = require("./routes/inventoryRoutes");
const publicRoutes = require("./routes/publicRoutes");

// Background service
const { runRequestExpiryTasks } = require("./utils/requestExpiryService");

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("JWT_SECRET must be set in .env and be at least 32 characters long.");
  process.exit(1);
}

const app = express();

// ---- Security middleware ----------------------------------------------

// app.use(
//   helmet({
//     // Allow the React app (another origin) to display uploaded photos.
//     crossOriginResourcePolicy: { policy: "cross-origin" }
//   })
// );

// const allowedOrigins = (process.env.CORS_ORIGIN || "http://localhost:5173")
//   .split(",")
//   .map((origin) => origin.trim());

// app.use(cors({ origin: allowedOrigins }));

const allowedOrigins = (process.env.CORS_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, "")); // Trailing slash auto-remove

const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (like Postman, curl, mobile apps)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions)); // Preflight OPTIONS explicitly handle karein

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" }
  })
);


app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many requests. Please try again later." }
  })
);

// Brute-force protection for login and registration.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many attempts. Please try again in 15 minutes." }
});

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Block NoSQL operator injection such as {"email": {"$gt": ""}}
app.use(sanitizeInput);

// Serve uploaded files. Hospital licence PDFs must never be public.
app.use(
  "/uploads",
  (req, res, next) => {
    if (path.extname(req.path).toLowerCase() === ".pdf") {
      return res.status(403).json({
        success: false,
        message: "Access to this document is restricted"
      });
    }
    next();
  },
  express.static(path.join(__dirname, "uploads"))
);

// ---- Routes -----------------------------------------------------------
app.use("/api/public", publicRoutes);
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api/auth", authRoutes);
app.use("/api/donors", donorRoutes);
app.use("/api/hospitals", hospitalRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/blood-requests", bloodRequestRoutes);
app.use("/api/request-matches", requestMatchRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/donations", donationRoutes);
app.use("/api/inventory", inventoryRoutes);

app.get("/", (req, res) => {
  return res.status(200).json({
    success: true,
    message: "DonorNexa Backend is running!"
  });
});

// API 404 handler
app.use((req, res) => {
  return res.status(404).json({
    success: false,
    message: "API endpoint not found"
  });
});

// Global error handler (also writes logs/error.log)
app.use((error, req, res, next) => {
  const status = error.statusCode || error.status || 500;

  if (status >= 500) {
    console.error("Global Server Error:", error);
    logError("Unhandled server error", error, req);
  }

  if (res.headersSent) {
    return next(error);
  }

  return res.status(status).json({
    success: false,
    message: status < 500 ? error.message : "Internal server error"
  });
});

process.on("unhandledRejection", (reason) => {
  logError(
    "Unhandled promise rejection",
    reason instanceof Error ? reason : new Error(String(reason))
  );
});

// Background expiry service (auto-expiry + "no response")
const startExpiryService = () => {
  const INTERVAL = 60 * 1000;
  let isRunning = false;

  const executeTasks = async () => {
    if (isRunning) return;
    isRunning = true;

    try {
      await runRequestExpiryTasks();
    } catch (error) {
      logError("Background expiry task failed", error);
    } finally {
      isRunning = false;
    }
  };

  executeTasks();

  const interval = setInterval(executeTasks, INTERVAL);

  if (typeof interval.unref === "function") interval.unref();

  console.log("Request expiry background service started.");
};

const startServer = async () => {
  try {
    await connectDB();

    const PORT = process.env.PORT || 5000;

    app.listen(PORT, () => {
      console.log(`DonorNexa server running on port ${PORT}`);
      startExpiryService();
    });
  } catch (error) {
    logError("Server startup failed", error);
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

startServer();
