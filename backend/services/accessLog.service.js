"use strict";

const mongoose = require("mongoose");
const AccessLog = require("../models/AccessLog.model");
const tenantContext = require("../utils/tenantContext");
const logger = require("../utils/logger");

const KINDS = ["api", "management"];
const OUTCOMES = ["ok", "blocked", "failed"];

const outcomeFor = (status) => (status < 400 ? "ok" : status === 401 || status === 403 || status === 429 ? "blocked" : "failed");

/** Write one row. Never throws: logging must not break a request. `schoolId` puts the row in the right school even outside a school request. */
const record = async (entry, schoolId) => {
  const doc = {
    kind: entry.kind,
    keyId: entry.keyId || null,
    keyLabel: String(entry.keyLabel || "").slice(0, 120),
    method: entry.method || "GET",
    endpoint: entry.endpoint || "",
    path: String(entry.path || "").slice(0, 300),
    status: entry.status || 200,
    outcome: entry.outcome || outcomeFor(entry.status || 200),
    reason: String(entry.reason || "").slice(0, 200),
    ip: entry.ip || null,
    ms: Math.round(entry.ms || 0),
  };
  try {
    if (schoolId) await tenantContext.run(schoolId, false, () => AccessLog.create(doc));
    else await AccessLog.create(doc);
  } catch (err) {
    logger.error(`Failed to write access log: ${err.message}`);
  }
};

const buildFilter = ({ kind, keyId, outcome, from, to }) => {
  const f = {};
  if (KINDS.includes(kind)) f.kind = kind;
  if (typeof keyId === "string" && mongoose.Types.ObjectId.isValid(keyId)) f.keyId = new mongoose.Types.ObjectId(keyId);
  if (OUTCOMES.includes(outcome)) f.outcome = outcome;
  const range = {};
  const start = typeof from === "string" ? new Date(from) : null;
  const end = typeof to === "string" ? new Date(to) : null;
  if (start && !Number.isNaN(start.getTime())) range.$gte = start;
  if (end && !Number.isNaN(end.getTime())) range.$lte = new Date(end.getTime() + 86399999);
  if (Object.keys(range).length) f.createdAt = range;
  return f;
};

const list = async (q) => {
  const filter = buildFilter(q);
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(q.limit, 10) || 25));
  const [rows, total] = await Promise.all([
    AccessLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AccessLog.countDocuments(filter),
  ]);
  return { rows, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/** Last `days` days: requests per day, top endpoints, blocked/failed counts. */
const summary = async ({ kind, keyId, days = 14 }) => {
  const span = Math.min(90, Math.max(1, parseInt(days, 10) || 14));
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (span - 1));
  const filter = { ...buildFilter({ kind, keyId }), createdAt: { $gte: since } };
  const [perDay, byEndpoint, byOutcome] = await Promise.all([
    AccessLog.aggregate([
      { $match: filter },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, total: { $sum: 1 }, problems: { $sum: { $cond: [{ $eq: ["$outcome", "ok"] }, 0, 1] } } } },
    ]),
    AccessLog.aggregate([{ $match: filter }, { $group: { _id: "$endpoint", count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 6 }]),
    AccessLog.aggregate([{ $match: filter }, { $group: { _id: "$outcome", count: { $sum: 1 } } }]),
  ]);
  const map = new Map(perDay.map((d) => [d._id, d]));
  const series = [];
  for (let i = 0; i < span; i++) {
    const d = new Date(since);
    d.setUTCDate(since.getUTCDate() + i);
    const key = d.toISOString().slice(0, 10);
    const hit = map.get(key);
    series.push({ date: key, total: hit ? hit.total : 0, problems: hit ? hit.problems : 0 });
  }
  const counts = Object.fromEntries(byOutcome.map((o) => [o._id, o.count]));
  return {
    days: span,
    series,
    topEndpoints: byEndpoint.map((e) => ({ endpoint: e._id || "(other)", count: e.count })),
    totals: { ok: counts.ok || 0, blocked: counts.blocked || 0, failed: counts.failed || 0 },
  };
};

// A cell that starts with = + - @ can run as a formula when the CSV is opened in a spreadsheet; neutralise it.
const csvCell = (v) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

const toCsv = async (q) => {
  const rows = await AccessLog.find(buildFilter(q)).sort({ createdAt: -1 }).limit(10000).lean();
  const head = ["Time", "Type", "Key / link", "Method", "Endpoint", "Path", "Status", "Result", "Reason", "IP", "Time taken (ms)"];
  const lines = rows.map((r) =>
    [new Date(r.createdAt).toISOString(), r.kind, r.keyLabel, r.method, r.endpoint, r.path, r.status, r.outcome, r.reason, r.ip, r.ms].map(csvCell).join(","),
  );
  return [head.map(csvCell).join(","), ...lines].join("\r\n");
};

module.exports = { record, list, summary, toCsv, outcomeFor, csvCell, buildFilter };
