const express = require("express");
const router = express.Router();
const db = require("../dbFunctions");
const requireAuth = require("../middleware/requireAuth");
const requireAdmin = require("../middleware/requireAdmin");

// SIM Stock: every logged-in user can see, add and edit SIMs (e.g. mark one
// Activated and note its number). Only Admin can delete a SIM.

const STATUSES = ["New", "Activated"];

// Trims and checks the form fields; returns { error } or { sim }.
function readSim(body) {
  const sim_code = String(body.sim_code || "").trim();
  const status = STATUSES.find((s) => s.toLowerCase() === String(body.status || "").trim().toLowerCase());
  const number = String(body.number || "").trim();
  const comment = String(body.comment || "").trim();

  if (!sim_code) return { error: "Please enter a SIM Code." };
  if (sim_code.length > 50) return { error: "SIM Code is too long (max 50 characters)." };
  if (!status) return { error: "Please choose New or Activated." };
  if (number.length > 30) return { error: "Number is too long (max 30 characters)." };
  if (comment.length > 500) return { error: "Comment is too long (max 500 characters)." };

  return { sim: { sim_code, status, number: number || null, comment: comment || null } };
}

function duplicateError(res, sim_code) {
  return res.status(409).json({ error: `SIM Code "${sim_code}" is already in the list.` });
}

// GET /api/sim-stock - the full list (filtered/searched on the page).
router.get("/", requireAuth, async (req, res) => {
  try {
    res.json(await db.listSimStock());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// POST /api/sim-stock - add a SIM.
router.post("/", requireAuth, async (req, res) => {
  const { error, sim } = readSim(req.body);
  if (error) return res.status(400).json({ error });

  try {
    const id = await db.addSim({ ...sim, username: req.user.username });
    await db.logActivity(
      req.user.username,
      `Added SIM : ${sim.sim_code} (${sim.status}${sim.number ? ", " + sim.number : ""})`
    );
    res.status(201).json({ id, ...sim });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return duplicateError(res, sim.sim_code);
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// PUT /api/sim-stock/:id - edit a SIM.
router.put("/:id", requireAuth, async (req, res) => {
  const { error, sim } = readSim(req.body);
  if (error) return res.status(400).json({ error });

  try {
    const before = await db.getSim(req.params.id);
    if (!before) return res.status(404).json({ error: "That SIM no longer exists." });

    await db.updateSim(req.params.id, { ...sim, username: req.user.username });

    const changes = [];
    if (before.sim_code !== sim.sim_code) changes.push(`code ${before.sim_code} → ${sim.sim_code}`);
    if (before.status !== sim.status) changes.push(`${before.status} → ${sim.status}`);
    if ((before.number || "") !== (sim.number || "")) changes.push(`number ${before.number || "—"} → ${sim.number || "—"}`);
    if ((before.comment || "") !== (sim.comment || "")) changes.push("comment changed");
    if (changes.length) {
      await db.logActivity(req.user.username, `Updated SIM : ${sim.sim_code} (${changes.join(", ")})`);
    }

    res.json({ id: Number(req.params.id), ...sim });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return duplicateError(res, sim.sim_code);
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// DELETE /api/sim-stock/:id - Admin only.
router.delete("/:id", requireAdmin, async (req, res) => {
  try {
    const before = await db.getSim(req.params.id);
    if (!before) return res.status(404).json({ error: "That SIM no longer exists." });

    await db.deleteSim(req.params.id);
    await db.logActivity(req.user.username, `Deleted SIM : ${before.sim_code}`);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

module.exports = router;
