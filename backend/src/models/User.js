
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const userSchema = new mongoose.Schema(
  {
    // Username
    username: {
      type: String,
      required: [true, "Username is required"],
      unique: true,
      trim: true,
      lowercase: true,
      minlength: 3,
      maxlength: 24,
      match: [
        /^[a-z0-9_]+$/,
        "Username can only contain lowercase letters, numbers and underscores"
      ]
    },

    // Email (Optional)
    email: {
      type: String,
      lowercase: true,
      trim: true,
      sparse: true,
      unique: true,
      default: undefined,
      maxlength: 254
    },

    // Password
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: 8,
      maxlength: 72,
      select: false
    },

    // User Role
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user"
    },

    // Account Status
    status: {
      type: String,
      enum: ["active", "suspended", "banned"],
      default: "active"
    },

    // Country
    country: {
      type: String,
      default: "BD",
      uppercase: true,
      trim: true,
      maxlength: 2
    },

    // User Interests
    interests: {
      type: [{
        type: String,
        trim: true,
        lowercase: true,
        maxlength: 30
      }],
      default: [],
      validate: {
        validator: function (items) {
          return items.length <= 20 &&
            new Set(items).size === items.length;
        },
        message: "Maximum 20 unique interests allowed"
      }
    },

    // Profile Avatar
    avatar: {
      type: String,
      default: null
    },

    // Email Verification
    isVerified: {
      type: Boolean,
      default: false
    },

    // Last Active Time
    lastSeen: {
      type: Date,
      default: null
    },

    // Account Activity
    isOnline: {
      type: Boolean,
      default: false
    },

    // Account Creation IP should not be stored here.
    // Online presence will be managed through Redis.
  },
  {
    timestamps: true
  }
);

// Password Hashing
userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  const salt = await bcrypt.genSalt(12);

  this.password = await bcrypt.hash(
    this.password,
    salt
  );
});

// Compare Password
userSchema.methods.comparePassword = async function (
  enteredPassword
) {
  return bcrypt.compare(
    enteredPassword,
    this.password
  );
};

// Remove sensitive fields from JSON output
userSchema.set("toJSON", {
  transform: function (doc, ret) {
    delete ret.password;
    delete ret.__v;
    return ret;
  }
});

// Export Model
module.exports = mongoose.model("User", userSchema);
