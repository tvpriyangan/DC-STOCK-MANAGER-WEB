const express = require("express");
const router = express.Router();
const db = require("../dbFunctions");
const requireAuth = require("../middleware/requireAuth");
const requireAdmin = require("../middleware/requireAdmin");
const fs = require("fs");
const path = require("path");
const github = require("../githubImages");
const { imagesDir } = require("./images");

// Tools:
// - Everyone can add a new tool (name, photo) directly; count 1 with a
//   photo, 0 without.
// - The count goes UP only by adding a photo (POST /:id/photos, anyone,
//   no reason): one photo = one piece. Photos never replace each other.
// - After that, only Admin changes or deletes a tool directly. Anyone
//   else's change (count, name, photo) or delete must carry a reason and
//   becomes a request: the tool shows a "requested" tag and stays as it
//   was until an Admin approves (the change is applied) or rejects it.
// Photos: the page first uploads the photo with POST /api/images/upload
// (kind=tool), which commits it to public/images in the GitHub repo, then
// sends the returned path (images/tool-<name>-<id>.jpg) here.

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

// One-line reason; returns { error } or { reason }.
function readReason(body) {
  const reason = String(body.reason || "").replace(/\s+/g, " ").trim();
  if (!reason) return { error: "Please enter a reason (one line)." };
  if (reason.length > 200) return { error: "Reason is too long (max 200 characters)." };
  return { reason };
}

function isAdmin(user) {
  return (user.role || "").trim().toLowerCase() === "admin";
}

// Human-readable list of what differs between a tool and the new values.
// photo: undefined = unchanged, null = removed, string = new path.
function describeChanges(before, { name, quantity, image_path }) {
  const changes = [];
  if (name !== undefined && name !== before.name) changes.push(`name ${before.name} → ${name}`);
  if (quantity !== undefined && quantity !== before.quantity) changes.push(`count ${before.quantity} → ${quantity}`);
  if (image_path !== undefined && image_path !== before.image_path) {
    changes.push(image_path ? `photo ${image_path}` : "photo removed");
  }
  return changes;
}

function duplicateError(res, name) {
  return res.status(409).json({ error: `A tool named "${name}" is already in the list.` });
}

const ALREADY_REQUESTED = "This tool already has a request waiting for Admin.";

function serverError(res, err) {
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
}

// GET /api/tools - all tools, with any open request.
router.get("/", requireAuth, async (req, res) => {
  try {
    res.json(await db.listTools());
  } catch (err) {
    serverError(res, err);
  }
});

// The count only goes UP by taking a photo: one photo = one piece.
const PHOTO_FOR_MORE = "To add one more, take its photo with 📷 (each photo adds 1 to the count).";

// POST /api/tools - add a tool (everyone, no approval needed). Its count
// starts at 1 with a photo, 0 without; more pieces are added with photos.
router.post("/", requireAuth, async (req, res) => {
  const { error, tool } = readTool(req.body);
  if (error) return res.status(400).json({ error });
  tool.quantity = tool.image_path ? 1 : 0;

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

// PUT /api/tools/:id { name, quantity, image_path?, reason } - Admin saves
// straight away (reason optional); anyone else sends a change request
// (reason required).
router.put("/:id", requireAuth, async (req, res) => {
  const { error, tool } = readTool(req.body);
  if (error) return res.status(400).json({ error });
  const admin = isAdmin(req.user);
  const reasonCheck = readReason(req.body);
  if (!admin && reasonCheck.error) return res.status(400).json({ error: reasonCheck.error });
  const reasonNote = reasonCheck.reason ? ` · Reason: ${reasonCheck.reason}` : "";

  try {
    const before = await db.getTool(req.params.id);
    if (!before) return res.status(404).json({ error: "That tool no longer exists." });
    // Count up and new photos only come through POST /:id/photos. Here the
    // main photo can only be removed (null), not replaced.
    if (tool.quantity > before.quantity) return res.status(400).json({ error: PHOTO_FOR_MORE });
    if (tool.image_path) return res.status(400).json({ error: "New photos are added with 📷, they don't replace the old one." });
    const changes = describeChanges(before, tool);

    if (admin) {
      await db.updateTool(before.id, { ...tool, username: req.user.username });
      if (changes.length) {
        await db.logActivity(req.user.username, `Updated Tool : ${tool.name} (${changes.join(", ")})${reasonNote}`);
      }
      return res.json(await db.getTool(before.id));
    }

    if (!changes.length) return res.status(400).json({ error: "Nothing was changed." });
    if (before.pending_action) return res.status(409).json({ error: ALREADY_REQUESTED });

    // Store only what differs; '' = remove photo.
    const changed = await db.requestToolChange(before.id, {
      name: tool.name !== before.name ? tool.name : null,
      quantity: tool.quantity !== before.quantity ? tool.quantity : null,
      image_path:
        tool.image_path === undefined || tool.image_path === before.image_path ? null : tool.image_path || "",
      username: req.user.username,
      reason: reasonCheck.reason,
    });
    if (!changed) return res.status(409).json({ error: ALREADY_REQUESTED });

    await db.logActivity(
      req.user.username,
      `Requested Tool change : ${before.name} (${changes.join(", ")})${reasonNote}`
    );
    res.json({ ...(await db.getTool(before.id)), requested: true });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") return duplicateError(res, tool.name);
    serverError(res, err);
  }
});

// PATCH /api/tools/:id/count { change: -1 | ... } - Admin's quick − button.
// Others lower counts through PUT (a request with a reason). Counts go up
// only with a photo (POST /:id/photos).
router.patch("/:id/count", requireAdmin, async (req, res) => {
  const change = Number(req.body.change);
  if (!Number.isInteger(change) || change === 0 || Math.abs(change) > MAX_QUANTITY) {
    return res.status(400).json({ error: "Invalid count change." });
  }
  if (change > 0) return res.status(400).json({ error: PHOTO_FOR_MORE });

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

// POST /api/tools/:id/delete { reason } - Admin deletes straight away;
// anyone else's delete becomes a request (reason required).
router.post("/:id/delete", requireAuth, async (req, res) => {
  const admin = isAdmin(req.user);
  const { error, reason } = readReason(req.body);
  if (!admin && error) return res.status(400).json({ error });
  const reasonNote = reason ? ` (Reason: ${reason})` : "";

  try {
    const before = await db.getTool(req.params.id);
    if (!before) return res.status(404).json({ error: "That tool no longer exists." });

    if (admin) {
      await db.deleteTool(before.id);
      await db.logActivity(req.user.username, `Deleted Tool : ${before.name}${reasonNote}`);
      return res.json({ success: true, deleted: true });
    }

    const changed = before.pending_action
      ? 0
      : await db.requestToolDelete(before.id, { username: req.user.username, reason });
    if (!changed) return res.status(409).json({ error: ALREADY_REQUESTED });

    await db.logActivity(req.user.username, `Requested Tool delete : ${before.name}${reasonNote}`);
    res.json({ success: true, requested: true });
  } catch (err) {
    serverError(res, err);
  }
});

// ---- More photos of one tool (e.g. one per driller) ----
// Anyone can add a photo straight away (no reason); each photo adds 1 to
// the tool's count - the only way the count goes up.
// Deleting one works like deleting a tool: Admin deletes at once; anyone
// else's delete needs a reason and waits for Admin to approve or reject.
// A deleted photo's file also goes from GitHub, unless a product or
// another tool still uses it.

const MAX_TOOL_PHOTOS = 50;
// Only tool photos uploaded from this app (images/tool-...), so a delete
// can never touch a product photo.
const TOOL_PHOTO_RE = /^images\/tool-[A-Za-z0-9._-]{1,200}\.(jpe?g|png|webp)$/i;

// POST /api/tools/:id/photos { image_path } - the page uploads the photo
// with POST /api/images/upload (kind=tool) first.
router.post("/:id/photos", requireAuth, async (req, res) => {
  const imagePath = String(req.body.image_path || "").trim();
  if (!TOOL_PHOTO_RE.test(imagePath) || imagePath.includes("..")) {
    return res.status(400).json({ error: "That photo could not be saved. Please take it again." });
  }
  try {
    const tool = await db.getTool(req.params.id);
    if (!tool) return res.status(404).json({ error: "That tool no longer exists." });
    if (tool.photos.some((p) => p.image_path === imagePath)) {
      return res.status(201).json(await db.getTool(tool.id)); // already added (a retried save)
    }
    if (tool.photos.length >= MAX_TOOL_PHOTOS) {
      return res.status(400).json({ error: `A tool can have at most ${MAX_TOOL_PHOTOS} extra photos.` });
    }
    await db.addToolPhoto(tool.id, imagePath, req.user.username); // also count + 1
    await db.logActivity(
      req.user.username,
      `Added Tool photo : ${tool.name} (count ${tool.quantity} → ${tool.quantity + 1}, ${imagePath})`
    );
    res.status(201).json(await db.getTool(tool.id));
  } catch (err) {
    serverError(res, err);
  }
});

// Removes a photo row, logs it, and deletes its file in the background.
// e.g. "Deleted Tool photo : Driller (images/tool-....jpg, Reason: blurry)".
async function deletePhoto(photo, tool, username, action, note = "") {
  await db.deleteToolPhoto(photo.id);
  await db.logActivity(username, `${action} : ${tool.name} (${photo.image_path}${note})`);
  removeImageFile(photo.image_path, username).catch((err) =>
    console.error("Could not delete tool photo file:", err.message)
  );
}

// Finds tool :id and its photo :photoId, or answers 404.
async function findPhoto(req, res) {
  const tool = await db.getTool(req.params.id);
  const photo = tool && tool.photos.find((p) => String(p.id) === String(req.params.photoId));
  if (!photo) {
    res.status(404).json({ error: "That photo no longer exists." });
    return {};
  }
  return { tool, photo };
}

const PHOTO_ALREADY_REQUESTED = "This photo already has a delete request waiting for Admin.";

// POST /api/tools/:id/photos/:photoId/delete { reason } - Admin deletes at
// once; anyone else's delete becomes a request (reason required).
router.post("/:id/photos/:photoId/delete", requireAuth, async (req, res) => {
  const admin = isAdmin(req.user);
  const { error, reason } = readReason(req.body);
  if (!admin && error) return res.status(400).json({ error });

  try {
    const { tool, photo } = await findPhoto(req, res);
    if (!photo) return;

    if (admin) {
      await deletePhoto(photo, tool, req.user.username, "Deleted Tool photo", reason ? `, Reason: ${reason}` : "");
      return res.json({ ...(await db.getTool(tool.id)), deleted: true });
    }

    const changed = await db.requestToolPhotoDelete(photo.id, { username: req.user.username, reason });
    if (!changed) return res.status(409).json({ error: PHOTO_ALREADY_REQUESTED });
    await db.logActivity(req.user.username, `Requested Tool photo delete : ${tool.name} (${photo.image_path}, Reason: ${reason})`);
    res.json({ ...(await db.getTool(tool.id)), requested: true });
  } catch (err) {
    serverError(res, err);
  }
});

// POST /api/tools/:id/photos/:photoId/approve | reject - Admin only.
router.post("/:id/photos/:photoId/:decision(approve|reject)", requireAdmin, async (req, res) => {
  try {
    const { tool, photo } = await findPhoto(req, res);
    if (!photo) return;
    if (!photo.delete_requested_by) return res.status(409).json({ error: "This photo has no request waiting." });

    const by = photo.delete_requested_by;
    const reason = photo.delete_reason || "-";
    if (req.params.decision === "approve") {
      await deletePhoto(photo, tool, req.user.username, "Approved Tool photo delete", `; requested by ${by}, Reason: ${reason}`);
    } else {
      await db.clearToolPhotoRequest(photo.id);
      await db.logActivity(req.user.username, `Rejected Tool photo delete : ${tool.name} (requested by ${by})`);
    }
    res.json(await db.getTool(tool.id));
  } catch (err) {
    serverError(res, err);
  }
});

// Deletes images/<file> from GitHub and this server's disk, if nothing uses it.
async function removeImageFile(imagePath, username) {
  if (!TOOL_PHOTO_RE.test(imagePath) || (await db.isImageInUse(imagePath))) return;
  const filename = imagePath.slice("images/".length);
  try {
    fs.unlinkSync(path.join(imagesDir, filename));
  } catch (err) {
    if (err.code !== "ENOENT") console.error("Could not delete local tool photo:", err.message);
  }
  if (github.isConfigured()) await github.deleteImage(filename, username, "tool");
}

// POST /api/tools/:id/approve - Admin only: apply the change, or delete.
router.post("/:id/approve", requireAdmin, async (req, res) => {
  try {
    const tool = await db.getTool(req.params.id);
    if (!tool) return res.status(404).json({ error: "That tool no longer exists." });
    const action = tool.pending_action;
    if (!action) return res.status(409).json({ error: "This tool has no request waiting." });

    const by = tool.requested_by || "unknown";
    const reason = tool.request_reason || "-";
    if (action === "delete") {
      await db.deleteTool(tool.id);
      await db.logActivity(req.user.username, `Approved Tool delete : ${tool.name} (requested by ${by}, Reason: ${reason})`);
    } else {
      const changes = describeChanges(tool, {
        name: tool.pending_name ?? undefined,
        quantity: tool.pending_quantity ?? undefined,
        image_path: tool.pending_image_path === null ? undefined : tool.pending_image_path || null,
      });
      try {
        await db.applyToolChange(tool.id, req.user.username);
      } catch (err) {
        if (err.code === "ER_DUP_ENTRY") return duplicateError(res, tool.pending_name);
        throw err;
      }
      await db.logActivity(
        req.user.username,
        `Approved Tool change : ${tool.name} (${changes.join(", ") || "no change"}; requested by ${by}, Reason: ${reason})`
      );
    }
    res.json({ success: true, action });
  } catch (err) {
    serverError(res, err);
  }
});

// POST /api/tools/:id/reject - Admin only: the tool stays as it was.
router.post("/:id/reject", requireAdmin, async (req, res) => {
  try {
    const tool = await db.getTool(req.params.id);
    if (!tool) return res.status(404).json({ error: "That tool no longer exists." });
    const action = tool.pending_action;
    if (!action) return res.status(409).json({ error: "This tool has no request waiting." });

    await db.clearToolRequest(tool.id);
    await db.logActivity(
      req.user.username,
      `Rejected Tool ${action} : ${tool.name} (requested by ${tool.requested_by || "unknown"})`
    );
    res.json({ success: true, action });
  } catch (err) {
    serverError(res, err);
  }
});

module.exports = router;
