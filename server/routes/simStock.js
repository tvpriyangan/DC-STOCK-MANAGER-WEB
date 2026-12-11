const express = require("express");
const router = express.Router();
const db = require("../dbFunctions");
const requireAuth = require("../middleware/requireAuth");
const requireAdmin = require("../middleware/requireAdmin");

// SIM Stock: every logged-in user can see and edit SIMs (e.g. mark one
// Activated and note its number).
// Adding and deleting: Admin does it directly. Anyone else's add or delete
// becomes a request (the SIM shows a "requested" tag) until an Admin
// approves or rejects it. Every delete needs a one-line reason, such as
// the customer's name.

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

function isAdmin(user) {
  return (user.role || "").trim().toLowerCase() === "admin";
}

function duplicateError(res, sim_code) {
  return res.status(409).json({ error: `SIM Code "${sim_code}" is already in the list.` });
}

function serverError(res, err) {
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
}

// GET /api/sim-stock - the full list (filtered/searched on the page).
router.get("/", requireAuth, async (req, res) => {
  try {
    res.json(await db.listSimStock());
  } catch (err) {
    serverError(res, err);
  }
});

// POST /api/sim-stock - add a SIM. From a non-Admin it goes in as an
// "add requested" SIM that waits for Admin approval.
router.post("/", requireAuth, async (req, res) => {
  const { error, sim } = readSim(req.body);
  if (error) return res.status(400).json({ error });

  const admin = isAdmin(req.user);
  try {
    const pendingAction = admin ? null : "add";
    const id = await db.addSim({ ...sim, username: req.user.username, pendingAction });
    const details = `${sim.sim_code} (${sim.status}${sim.number ? ", " + sim.number : ""})`;
    await db.logActivity(req.user.username, admin ? `Added SIM : ${details}` : `Requested SIM add : ${details}`);
    res.status(201).json({ id, ...sim, pending_action: pendingAction });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return duplicateError(res, sim.sim_code);
    serverError(res, err);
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
    serverError(res, err);
  }
});

// POST /api/sim-stock/:id/delete { reason } - Admin deletes straight away;
// anyone else's delete becomes a "delete requested" SIM for Admin to approve.
router.post("/:id/delete", requireAuth, async (req, res) => {
  const reason = String(req.body.reason || "").replace(/\s+/g, " ").trim();
  if (!reason) return res.status(400).json({ error: "Please enter a reason (one line, e.g. customer name)." });
  if (reason.length > 200) return res.status(400).json({ error: "Reason is too long (max 200 characters)." });

  try {
    const before = await db.getSim(req.params.id);
    if (!before) return res.status(404).json({ error: "That SIM no longer exists." });

    if (isAdmin(req.user)) {
      await db.deleteSim(before.id);
      await db.logActivity(req.user.username, `Deleted SIM : ${before.sim_code} (Reason: ${reason})`);
      return res.json({ success: true, deleted: true });
    }

    const changed = before.pending_action
      ? 0
      : await db.requestSimDelete(before.id, { username: req.user.username, reason });
    if (!changed) return res.status(409).json({ error: "This SIM already has a request waiting for Admin." });

    await db.logActivity(req.user.username, `Requested SIM delete : ${before.sim_code} (Reason: ${reason})`);
    res.json({ success: true, requested: true });
  } catch (err) {
    serverError(res, err);
  }
});

// POST /api/sim-stock/:id/approve - Admin only. Approving an add keeps the
// SIM; approving a delete removes it.
router.post("/:id/approve", requireAdmin, async (req, res) => {
  try {
    const sim = await db.getSim(req.params.id);
    if (!sim) return res.status(404).json({ error: "That SIM no longer exists." });
    if (!sim.pending_action) return res.status(409).json({ error: "This SIM has no request waiting." });

    const action = sim.pending_action;
    const by = sim.requested_by || "unknown";
    if (action === "delete") {
      await db.deleteSim(sim.id);
      await db.logActivity(
        req.user.username,
        `Approved SIM delete : ${sim.sim_code} (requested by ${by}, Reason: ${sim.request_reason || "-"})`
      );
    } else {
      await db.clearSimRequest(sim.id);
      await db.logActivity(req.user.username, `Approved SIM add : ${sim.sim_code} (requested by ${by})`);
    }
    res.json({ success: true, action });
  } catch (err) {
    serverError(res, err);
  }
});

// POST /api/sim-stock/:id/reject - Admin only. Rejecting an add removes the
// requested SIM; rejecting a delete keeps the SIM as it was.
router.post("/:id/reject", requireAdmin, async (req, res) => {
  try {
    const sim = await db.getSim(req.params.id);
    if (!sim) return res.status(404).json({ error: "That SIM no longer exists." });
    if (!sim.pending_action) return res.status(409).json({ error: "This SIM has no request waiting." });

    const action = sim.pending_action;
    const by = sim.requested_by || "unknown";
    if (action === "add") {
      await db.deleteSim(sim.id);
      await db.logActivity(req.user.username, `Rejected SIM add : ${sim.sim_code} (requested by ${by})`);
    } else {
      await db.clearSimRequest(sim.id);
      await db.logActivity(req.user.username, `Rejected SIM delete : ${sim.sim_code} (requested by ${by})`);
    }
    res.json({ success: true, action });
  } catch (err) {
    serverError(res, err);
  }
});

module.exports = router;
