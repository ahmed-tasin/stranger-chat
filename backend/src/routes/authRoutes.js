
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const {
  createGuestSession,
  getGuestSession,
  register,
  login,
  me,
  logout
} = require("../controllers/authController");

const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many attempts. Please try again later."
  }
});

const guestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false
});

router.post("/guest", guestLimiter, createGuestSession);
router.get("/guest", getGuestSession);

router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);

router.get("/me", protect, me);
router.post("/logout", protect, logout);

module.exports = router;
