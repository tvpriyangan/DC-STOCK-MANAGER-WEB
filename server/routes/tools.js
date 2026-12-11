const express = require("express");
const router = express.Router();
const db = require("../dbFunctions");
const requireAuth = require("../middleware/requireAuth");
const requireAdmin = require("../middleware/requireAdmin");

// Tools: every logged-in user can add a tool (name, count, photo), edit it
// and update its count. Only Admin can delete a tool.
// Photos: the page first uploads the photo with POST /api/images/upload
// (kind=tool), which commits it to public/images in the GitHub repo, then
// saves the returned path (images/tool-<name>-<id>.jpg) here.

const MAX_QUANTITY = 1000000;
// A file directly in images/, with an image extension: no folders, no "..".
const IMAGE_PATH_RE = /^images\/[A-Za-z0-9][A-Za-z0-9._ ()-]{0,200}\.(jpe?g|png|webp)$/i;

// Trims and checks the form fields; returns { error } or { tool }.
// tool.image_path is a path (new photo), null (remove photo) or undefined
// (keep the current one).
function readTool(body) {
  const name = String(body.name || "").replace(/\s+/g, " ").trim();
  const quantity = Number(body.quantity);

  if (!name) return { error: "Please enter the tool name." };
  if (name.length > 100) return { error: "Tool name is too long (max 100 characters)." };
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) {
    return { error: "Count must be a whole number, 0 or more." };
  }

  let image_path;
  if (body.image_path === null || body.image_path === "") {
    image_path = null;
  } else if (body.image_path !== undefined) {
    image_path = String(body.image_path).trim();
    if (!IMAGE_PATH_RE.test(image_path) || image_path.includes("..")) {
      return { error: "That photo could not be saved. Please take it again." };
    }
  }

  return { tool: { name, quantity, image_path } };
}

function duplicateError(res, name) {
  return res.status(409).json({ error: `A tool named "${name}" is already in the list.` });
}

function serverError(res, err) {
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
}

// GET /api/tools - all tools with their photos.
router.get("/", requireAuth, async (req, res) => {
  try {
    res.json(await db.listTools());
  } catch (err) {
    serverError(res, err);
  }
});

// POST /api/tools - add a tool.
router.post("/", requireAuth, async (req, res) => {
  const { error, tool } = readTool(req.body);
  if (error) return res.status(400).json({ error });

  try {
    const id = await db.addTool({ ...tool, image_path: tool.image_path || null, username: req.user.username });
    await db.logActivity(
      req.user.username,
      `Added Tool : ${tool.name} (count ${tool.quantity}${tool.image_path ? ", photo " + tool.image_path : ""})`
    );
    res.status(201).json(await db.getTool(id));
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return duplicateError(res, tool.name);
    serverError(res, err);
  }
});

// PUT /api/tools/:id - edit name, count and/or photo.
router.put("/:id", requireAuth, async (req, res) => {
  const { error, tool } = readTool(req.body);
  if (error) return res.status(400).json({ error });

  try {
    const before = await db.getTool(req.params.id);
    if (!before) return res.status(404).json({ error: "That tool no longer exists." });

    await db.updateTool(before.id, { ...tool, username: req.user.username });

    const changes = [];
    if (before.name !== tool.name) changes.push(`name ${before.name} → ${tool.name}`);
    if (before.quantity !== tool.quantity) changes.push(`count ${before.quantity} → ${tool.quantity}`);
    if (tool.image_path !== undefined && tool.image_path !== before.image_path) {
      changes.push(tool.image_path ? `photo ${tool.image_path}` : "photo removed");
    }
    if (changes.length) {
      await db.logActivity(req.user.username, `Updated Tool : ${tool.name} (${changes.join(", ")})`);
    }

    res.json(await db.getTool(before.id));
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return duplicateError(res, tool.name);
    serverError(res, err);
  }
});

// PATCH /api/tools/:id/count { change: +1 | -1 | ... } - quick +/- buttons.
router.patch("/:id/count", requireAuth, async (req, res) => {
  const change = Number(req.body.change);
  if (!Number.isInteger(change) || change === 0 || Math.abs(change) > MAX_QUANTITY) {
    return res.status(400).json({ error: "Invalid count change." });
  }

  try {
    const before = await db.getTool(req.params.id);
    if (!before) return res.status(404).json({ error: "That tool no longer exists." });

    await db.changeToolQuantity(before.id, change, req.user.username);
    const after = await db.getTool(before.id);
    if (after && after.quantity !== before.quantity) {
      await db.logActivity(
        req.user.username,
        `Tool count : ${before.name} ${before.quantity} → ${after.quantity}`
      );
    }
    res.json({ id: before.id, quantity: after ? after.quantity : 0 });
  } catch (err) {
    serverError(res, err);
  }
});

// DELETE /api/tools/:id - Admin only.
router.delete("/:id", requireAdmin, async (req, res) => {
  try {
    const before = await db.getTool(req.params.id);
    if (!before) return res.status(404).json({ error: "That tool no longer exists." });

    await db.deleteTool(before.id);
    await db.logActivity(req.user.username, `Deleted Tool : ${before.name}`);
    res.json({ success: true });
  } catch (err) {
    serverError(res, err);
  }
});

module.exports = router;
