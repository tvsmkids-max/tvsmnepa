"use strict";

const express = require("express");
const router = express.Router();
const accessLog = require("../services/accessLog.service");
const { authenticate } = require("../middlewares/auth.middleware");
const { adminOnly } = require("../middlewares/rbac.middleware");
const { sendResponse } = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");

router.use(authenticate, adminOnly);

// Which of the two features the platform owner has switched on for this school.
router.get(
  "/features",
  asyncHandler(async (req, res) => {
    const f = (req.school && req.school.features) || {};
    return sendResponse(res).success({
      message: "OK",
      data: { externalApi: f.externalApi !== false, managementLinks: f.managementLinks !== false },
    });
  }),
);

router.get(
  "/",
  asyncHandler(async (req, res) => sendResponse(res).success({ message: "Usage log fetched", data: await accessLog.list(req.query) })),
);

router.get(
  "/summary",
  asyncHandler(async (req, res) => sendResponse(res).success({ message: "Usage summary fetched", data: await accessLog.summary(req.query) })),
);

router.get(
  "/export",
  asyncHandler(async (req, res) => {
    const csv = await accessLog.toCsv(req.query);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="usage-log.csv"');
    return res.send("\uFEFF" + csv);
  }),
);

module.exports = router;
