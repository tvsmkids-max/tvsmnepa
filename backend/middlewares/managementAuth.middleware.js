"use strict";

const ManagementAccess = require("../models/ManagementAccess.model");
const { continueInSchool } = require("./tenant.middleware");
const { sendResponse } = require("../utils/apiResponse");
const accessLog = require("../services/accessLog.service");

/**
 * Validates management secret key from URL params
 * Logs the access if valid
 */
const validateManagementKey = async (req, res, next) => {
  try {
    const { secretKey } = req.params;

    if (!secretKey || typeof secretKey !== "string") {
      return sendResponse(res).unauthorized({
        message: "Access key required",
      });
    }

    const access = await ManagementAccess.validateAccess(secretKey);
    if (!access) {
      return sendResponse(res).unauthorized({
        message: "Invalid or expired access key",
      });
    }

    // Log access (fire and forget)
    ManagementAccess.logAccess(access._id, req.ip).catch(() => {
      // Silent fail — don't block on logging
    });

    req.managementAccess = access;
    const tagged = await ManagementAccess.findById(access._id).select("+school").lean();
    const schoolId = tagged && tagged.school;

    // One usage-log row per request. The secret key is never written: the path shows only what was asked for.
    const started = Date.now();
    const rest = String(req.path || "").split("/").filter(Boolean).slice(1); // drop the key segment
    res.on("finish", () => {
      accessLog.record(
        {
          kind: "management",
          keyId: access._id,
          keyLabel: access.label,
          method: req.method,
          endpoint: rest[0] || "",
          path: `/management/***/${rest.join("/")}`,
          status: res.statusCode,
          reason: res.locals.accessReason || "",
          ip: req.ip,
          ms: Date.now() - started,
        },
        schoolId,
      );
    });

    return continueInSchool(req, res, (err) => {
      if (err) return next(err);
      if (req.school && req.school.features && req.school.features.managementLinks === false) {
        res.locals.accessReason = "Management links are turned off for this school";
        return sendResponse(res).error({
          statusCode: 403,
          message: "Management links are turned off for this school. Please contact support.",
        });
      }
      return next();
    }, schoolId);
  } catch (err) {
    return sendResponse(res).serverError({
      message: "Access validation failed",
    });
  }
};

module.exports = { validateManagementKey };
