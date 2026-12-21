
const dns = require("node:dns");
dns.setServers(["1.1.1.1"]);

// Load environment variables first
const dotenv = require("dotenv");
dotenv.config();

const express = require("express");
const http = require("http");
const cors = require("cors");
const helmet = require("helmet");
const mongoose = require("mongoose");
const cookieParser = require("cookie-parser");
const { Server } = require("socket.io");

// Config
const connectDB = require("./config/db");
const redis = require("./config/redis");

// Routes
const authRoutes = require("./routes/authRoutes");

// Socket handler
const setupSocket = require("./socket/socketHandler");

const app = express();
const server = http.createServer(app);

// Middleware
app.use(helmet());

app.use(cors({
  origin: process.env.CLIENT_URL,
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"]
}));

app.use(express.json({ limit: "10kb" }));
app.use(cookieParser());

// API Routes
app.use("/api/auth", authRoutes);

// Socket.IO
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL,
    methods: ["GET", "POST"],
    credentials: true
  }
});

// Initialize Socket.IO
setupSocket(io);

// Home route
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Anonymous Chat API is running"
  });
});

// Health check
app.get("/api/health", async (req, res) => {
  try {
    await redis.ping();

    res.json({
      success: true,
      database:
        mongoose.connection.readyState === 1
          ? "connected"
          : "disconnected",
      redis: "connected",
      socket: "enabled"
    });

  } catch (error) {
    res.status(503).json({
      success: false,
      database:
        mongoose.connection.readyState === 1
          ? "connected"
          : "disconnected",
      redis: "disconnected",
      socket: "enabled"
    });
  }
});

// Start Server
const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    // MongoDB connection
    await connectDB();

    console.log("MongoDB connected successfully");

    // Redis connection check
    await redis.ping();

    console.log("Upstash Redis connected successfully");

    // Start HTTP + Socket server
    server.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      console.log("Socket.IO initialized");
    });

  } catch (error) {
    console.error("Server startup failed:", error.message);

    await redis.quit().catch(() => {});

    process.exit(1);
  }
}

// Graceful shutdown
async function shutdown() {
  console.log("Shutting down server...");

  io.close();

  await redis.quit().catch(() => {});
  await mongoose.disconnect().catch(() => {});

  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

startServer();
