
const crypto = require("crypto");
const User = require("../models/User");
const redis = require("../config/redis");
const jwt = require("jsonwebtoken");

const generateToken = require("../utils/generateToken");
const {
  createGuest,
  getGuest,
  deleteGuest
} = require("../services/guestService");

const guestCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  maxAge: 24 * 60 * 60 * 1000,
  path: "/"
};

// Create Guest
exports.createGuestSession = async (req, res) => {
  try {
    const guest = await createGuest();

    res.cookie("guest_session", guest.id, guestCookieOptions);

    res.status(201).json({
      success: true,
      message: "Guest session created",
      guest: {
        id: guest.id,
        type: guest.type
      }
    });

  } catch (error) {
  console.error("Create Guest Session Error:", error);

  res.status(500).json({
    success: false,
    message: "Could not create guest session",
    ...(process.env.NODE_ENV !== "production" && {
      error: error.message
    })
  });
  }
}

// Check Guest Session
exports.getGuestSession = async (req, res) => {
  try {
    const guest = await getGuest(
      req.cookies?.guest_session
    );

    if (!guest) {
      return res.status(401).json({
        success: false,
        message: "Guest session expired"
      });
    }

    res.json({
      success: true,
      guest: {
        id: guest.id,
        type: guest.type
      }
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// Register
exports.register = async (req, res) => {
  try {
    const { username, email, password } = req.body;

    if (
      !username ||
      !password ||
      typeof username !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required"
      });
    }

    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = typeof email === "string"
      ? email.trim().toLowerCase()
      : undefined;

    if (!/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
      return res.status(400).json({
        success: false,
        message: "Username must be 3-24 characters (letters, numbers, underscore)"
      });
    }

    if (password.length < 8 || password.length > 72) {
      return res.status(400).json({
        success: false,
        message: "Password must be 8-72 characters"
      });
    }

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: "Invalid email address"
      });
    }

    const conditions = [{ username: cleanUsername }];

    if (cleanEmail) {
      conditions.push({ email: cleanEmail });
    }

    const existing = await User.findOne({
      $or: conditions
    });

    if (existing) {
      return res.status(409).json({
        success: false,
        message: "Username or email already exists"
      });
    }

    const user = await User.create({
      username: cleanUsername,
      email: cleanEmail,
      password
    });

    // Preserve guest identity for future chat migration.
    const guestId = req.cookies?.guest_session;

    if (guestId) {
      const guest = await getGuest(guestId);

      if (guest) {
        await redis.set(
          `guest:upgrade:${guestId}`,
          user._id.toString(),
          "EX",
          60 * 60 * 24
        );

        await deleteGuest(guestId);
      }

      res.clearCookie("guest_session", {
        ...guestCookieOptions,
        maxAge: undefined
      });
    }

    const token = generateToken(user);

    res.status(201).json({
      success: true,
      message: "Registration successful",
      token,
      user: {
        id: user._id,
        username: user.username,
        role: user.role
      }
    });

  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Username or email already exists"
      });
    }

    console.error("Registration error:", error.message);

    res.status(500).json({
      success: false,
      message: "Registration failed"
    });
  }
};

// Login
exports.login = async (req, res) => {
  try {
    const { identifier, password } = req.body;

    if (
      typeof identifier !== "string" ||
      typeof password !== "string" ||
      !identifier.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Username/email and password required"
      });
    }

    const value = identifier.trim().toLowerCase();

    const user = await User.findOne({
      $or: [
        { username: value },
        { email: value }
      ]
    }).select("+password");

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    if (user.status !== "active") {
      return res.status(403).json({
        success: false,
        message: "Account unavailable"
      });
    }

    const token = generateToken(user);

    user.lastSeen = new Date();
    await user.save();

    res.json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id: user._id,
        username: user.username,
        role: user.role
      }
    });

  } catch (error) {
    console.error("Login error:", error.message);

    res.status(500).json({
      success: false,
      message: "Login failed"
    });
  }
};

// Current User
exports.me = async (req, res) => {
  res.json({
    success: true,
    user: {
      id: req.user._id,
      username: req.user.username,
      email: req.user.email,
      role: req.user.role,
      status: req.user.status
    }
  });
};

// Logout
exports.logout = async (req, res) => {
  try {
    const token = req.headers.authorization.split(" ")[1];

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET,
      { issuer: "stranger-chat" }
    );

    const remaining = decoded.exp - Math.floor(Date.now() / 1000);

    if (remaining > 0) {
      await redis.set(
        `revoked:${decoded.jti}`,
        "1",
        "EX",
        remaining
      );
    }

    res.json({
      success: true,
      message: "Logged out successfully"
    });

  } catch (error) {
    res.status(401).json({
      success: false,
      message: "Invalid token"
    });
  }
};
