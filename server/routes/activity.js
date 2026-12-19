const express = require("express");
const router = express.Router();
const db = require("../dbFunctions");
const requireAuth = require("../middleware/requireAuth");

// GET /api/activity?limit=1000&q=keyword&type=used|in|invoice|product
router.get("/", requireAuth, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 1000;
    const q = (req.query.q || "").trim();
    const type = (req.query.type || "").trim();
    const isAdmin = (req.user.role || "").trim().toLowerCase() === "admin";
    res.json(await db.getRecentActivities(limit, q, type, !isAdmin));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// GET /api/activity/count - how many history rows are saved in total
router.get("/count", requireAuth, async (req, res) => {
  try {
    res.json({ total: await db.countActivities() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

module.exports = router;
