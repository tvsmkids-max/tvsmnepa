"use strict";

const crypto = require("crypto");
const ExternalApiKey = require("../models/ExternalApiKey.model");
const { continueInSchool } = require("./tenant.middleware");
const env = require("../config/env");
const { sendResponse } = require("../utils/apiResponse");
const { getClientIp } = require("./audit.middleware");
const accessLog = require("../services/accessLog.service");
const { endpointFor, checkRequest, shapeResponse, createLimiter } = require("../utils/accessPolicy");

const limiter = createLimiter();

const FEATURE_OFF = "API access is turned off for this school. Please contact support.";

// Records a refused request for a key we can identify, so the school sees blocked attempts too.
const logRefusal = async (req, keyDoc, status, reason) => {
  if (!keyDoc) return;
  await accessLog.record(
    {
      kind: "api",
      keyId: keyDoc._id,
      keyLabel: keyDoc.label,
      method: req.method,
      endpoint: endpointFor(req.path) || "",
      path: `${req.baseUrl}${req.path}`,
      status,
      outcome: "blocked",
      reason,
      ip: getClientIp(req),
    },
    keyDoc.school,
  );
};

const READ_ONLY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Compares two secrets in constant time. Both are padded to the same length so the comparison time
// does not depend on where they differ; lengths must also match. Nothing is hashed or stored here.
const safeEqualString = (a, b) => {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  const size = Math.max(bufA.length, bufB.length, 1);
  const padA = Buffer.alloc(size);
  const padB = Buffer.alloc(size);
  bufA.copy(padA);
  bufB.copy(padB);
  return crypto.timingSafeEqual(padA, padB) && bufA.length === bufB.length;
};

const extractExternalKey = (req) => {
  const headerKey = req.headers["x-api-key"];
  if (headerKey && typeof headerKey === "string" && headerKey.trim()) {
    return headerKey.trim();
  }

  const authHeader = req.headers.authorization;
  if (
    authHeader &&
    typeof authHeader === "string" &&
    authHeader.startsWith("Bearer ")
  ) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  return null;
};

/**
 * Strictly blocks any mutating HTTP verb on external read-only endpoints.
 */
const enforceReadOnly = (req, res, next) => {
  if (!READ_ONLY_METHODS.has(req.method.toUpperCase())) {
    res.setHeader("Allow", "GET, HEAD, OPTIONS");
    return sendResponse(res).error({
      statusCode: 405,
      message: "Read-only API: Only GET requests are permitted.",
    });
  }
  return next();
};

/**
 * Validates the external API key from X-API-Key or Authorization: Bearer header.
 * Supports both Admin-created database keys and optional EXTERNAL_READONLY_API_KEY in .env.
 */
const validateExternalApiKey = async (req, res, next) => {
  try {
    const providedKey = extractExternalKey(req);

    if (!providedKey) {
      return sendResponse(res).unauthorized({
        message:
          "External API key required. Provide it in the X-API-Key header.",
      });
    }

    // 1. Check static .env key if configured
    if (
      env.EXTERNAL_READONLY_API_KEY &&
      env.EXTERNAL_READONLY_API_KEY.length >= 16 &&
      safeEqualString(providedKey, env.EXTERNAL_READONLY_API_KEY)
    ) {
      req.externalClient = {
        id: "env",
        label: "Environment Read-Only Key",
      };
      return continueInSchool(req, res, next, null); // the .env key belongs to the default school
    }

    // 2. Check database-managed API keys
    const keyDoc = await ExternalApiKey.validateKey(providedKey);
    if (!keyDoc) {
      const known = await ExternalApiKey.findAnyByKey(providedKey);
      if (known) {
        const expired = known.expiresAt && new Date(known.expiresAt) < new Date();
        await logRefusal(req, known, 401, expired ? "Key expired" : "Key revoked");
      }
      return sendResponse(res).unauthorized({
        message: "Invalid, revoked, or expired external API key.",
      });
    }

    // 3. Enforce per-key allowedOrigins if configured and Origin header is sent
    const origin = req.headers.origin;
    if (
      origin &&
      Array.isArray(keyDoc.allowedOrigins) &&
      keyDoc.allowedOrigins.length > 0 &&
      !keyDoc.allowedOrigins.includes(origin)
    ) {
      const withSchool = await ExternalApiKey.findById(keyDoc._id).select("+school").lean();
      await logRefusal(req, withSchool, 403, `Origin not allowed: ${String(origin).slice(0, 100)}`);
      return sendResponse(res).forbidden({
        message: `Origin ${origin} is not authorized for this API key.`,
      });
    }

    // Fire-and-forget usage tracking
    ExternalApiKey.logUsage(keyDoc._id, getClientIp(req)).catch(() => {});

    req.externalClient = {
      id: keyDoc._id,
      label: keyDoc.label,
      keyPrefix: keyDoc.keyPrefix,
      policy: {
        scopes: keyDoc.scopes || [],
        hidePersonalDetails: !!keyDoc.hidePersonalDetails,
        allowedClassIds: keyDoc.allowedClassIds || [],
        maxPastDays: keyDoc.maxPastDays || null,
        rateLimitPerMinute: keyDoc.rateLimitPerMinute || null,
      },
    };

    // The key only ever reads its own school's data.
    const tagged = await ExternalApiKey.findById(keyDoc._id).select("+school").lean();
    return continueInSchool(req, res, next, tagged && tagged.school);
  } catch {
    return sendResponse(res).error({
      statusCode: 500,
      message: "External API authentication failed.",
    });
  }
};

/**
 * Runs after the key is accepted and the school is known: owner switch, what the key may read,
 * its per-minute limit, trimming of personal details, and the usage log row for every request.
 */
const enforceKeyPolicy = (req, res, next) => {
  const client = req.externalClient || {};
  const policy = client.policy || {};
  const endpoint = endpointFor(req.path);
  const started = Date.now();
  const schoolId = req.school ? req.school._id : null;
  const keyId = client.id && client.id !== "env" ? client.id : null;

  res.on("finish", () => {
    accessLog.record(
      {
        kind: "api",
        keyId,
        keyLabel: client.label,
        method: req.method,
        endpoint: endpoint || "",
        path: `${req.baseUrl}${req.path}`,
        status: res.statusCode,
        reason: res.locals.accessReason || "",
        ip: getClientIp(req),
        ms: Date.now() - started,
      },
      schoolId,
    );
  });

  const refuse = (statusCode, message) => {
    res.locals.accessReason = message;
    return sendResponse(res).error({ statusCode, message });
  };

  if (req.school && req.school.features && req.school.features.externalApi === false) {
    return refuse(403, FEATURE_OFF);
  }
  const verdict = checkRequest(policy, endpoint, { params: { classId: (req.path.match(/^\/classes\/([^/]+)\/attendance/) || [])[1] }, query: req.query });
  if (!verdict.ok) return refuse(verdict.statusCode, verdict.message);
  if (keyId && !limiter.take(keyId, policy.rateLimitPerMinute)) {
    res.setHeader("Retry-After", "60");
    return refuse(429, "This API key has reached its requests-per-minute limit.");
  }

  const send = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode < 400 && body && body.success !== false && body.data !== undefined) {
      const shaped = shapeResponse(policy, endpoint, body.data);
      if (shaped.deny) {
        res.statusCode = shaped.deny.statusCode;
        res.locals.accessReason = shaped.deny.message;
        return send({ success: false, statusCode: shaped.deny.statusCode, message: shaped.deny.message });
      }
      return send({ ...body, data: shaped.data });
    }
    return send(body);
  };
  return next();
};

module.exports = {
  enforceReadOnly,
  validateExternalApiKey,
  enforceKeyPolicy,
};
