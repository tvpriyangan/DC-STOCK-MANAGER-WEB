const express = require("express");
const router = express.Router();
const db = require("../dbFunctions");
const requireAdmin = require("../middleware/requireAdmin");

// Every route in this file is Admin-only - only Admin manages users.
router.use(requireAdmin);

// Roles and statuses are stored in one spelling ("Admin"/"User",
// "Active"/"Inactive"), whatever capitals the form sends. A blank or unknown
// value gives null, so it is refused instead of being saved.
const ROLES = { admin: "Admin", user: "User" };
const STATUSES = { active: "Active", inactive: "Inactive" };
function pick(map, value) {
  return map[String(value || "").trim().toLowerCase()] || null;
}

// GET /api/users
router.get("/", async (req, res) => {
  try {
    res.json(await db.getAllUsers());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// GET /api/users/:id
router.get("/:id", async (req, res) => {
  try {
    const row = await db.getUserById(req.params.id);
    if (!row) return res.status(404).json({ error: "User not found." });
    res.json(row);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// POST /api/users
router.post("/", async (req, res) => {
  try {
    const { full_name, username, password } = req.body;
    const role = req.body.role ? pick(ROLES, req.body.role) : "User";
    const status = req.body.status ? pick(STATUSES, req.body.status) : "Active";
    if (!role) return res.status(400).json({ error: "Please choose a role (Admin or User)." });
    if (!status) return res.status(400).json({ error: "Please choose a status (Active or Inactive)." });
    const id = await db.addUser({ full_name, username, password, role, status });
    res.status(201).json({ id });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ error: "That username is already taken." });
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// PUT /api/users/:id
router.put("/:id", async (req, res) => {
  try {
    const { full_name, username, password } = req.body;
    const role = pick(ROLES, req.body.role);
    const status = pick(STATUSES, req.body.status);
    if (!role) return res.status(400).json({ error: "Please choose a role (Admin or User)." });
    if (!status) return res.status(400).json({ error: "Please choose a status (Active or Inactive)." });
    // Don't let Admin lock themselves out by editing their own account.
    if (String(req.params.id) === String(req.user.id) && (role !== "Admin" || status !== "Active")) {
      return res.status(400).json({ error: "You can't remove Admin or deactivate your own account." });
    }
    await db.updateUser(req.params.id, { full_name, username, password, role, status });
    res.json({ success: true });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ error: "That username is already taken." });
    }
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// PATCH /api/users/:id/toggle-status
router.patch("/:id/toggle-status", async (req, res) => {
  try {
    if (String(req.params.id) === String(req.user.id)) {
      return res.status(400).json({ error: "You can't deactivate your own account." });
    }
    const current = await db.getUserStatus(req.params.id);
    if (current === null) return res.status(404).json({ error: "User not found." });
    const next = current === "Active" ? "Inactive" : "Active";
    await db.updateUserStatus(req.params.id, next);
    res.json({ success: true, status: next });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// DELETE /api/users/:id
router.delete("/:id", async (req, res) => {
  try {
    await db.deleteUser(req.params.id);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

module.exports = router;
