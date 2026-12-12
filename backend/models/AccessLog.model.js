"use strict";

const mongoose = require("mongoose");
const tenantScope = require("./plugins/tenantScope");

// One row per request made with an API key or a management link. Belongs to one school.
// Never stores the key itself, request bodies or query values; rows delete themselves after 90 days.
const accessLogSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ["api", "management"], required: true, index: true },
    keyId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    keyLabel: { type: String, default: "", maxlength: 120 },
    method: { type: String, default: "GET", maxlength: 10 },
    endpoint: { type: String, default: "", maxlength: 120 }, // route name, e.g. "attendance"
    path: { type: String, default: "", maxlength: 300 }, // path only, with any secret removed
    status: { type: Number, default: 200 },
    outcome: { type: String, enum: ["ok", "blocked", "failed"], default: "ok", index: true },
    reason: { type: String, default: "", maxlength: 200 },
    ip: { type: String, default: null },
    ms: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

accessLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });
accessLogSchema.index({ kind: 1, createdAt: -1 });

accessLogSchema.plugin(tenantScope);

module.exports = mongoose.model("AccessLog", accessLogSchema);
