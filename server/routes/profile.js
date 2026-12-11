const express = require("express");
const router = express.Router();
const db = require("../dbFunctions");
const requireAuth = require("../middleware/requireAuth");
const fs = require("fs");
const path = require("path");
const github = require("../githubImages");
const { slugify, imagesDir } = require("./images");

// Profile photo of the logged-in user (any role): a small square photo shown
// in the Welcome bar. The page first uploads the photo with
// POST /api/images/upload (kind=profile), which commits it to public/images
// in the GitHub repo, then saves the returned path here.
// Each user can only change their own photo.

// images/profile-<name>-<id>.jpg|png|webp directly in images/, no folders.
const PROFILE_PATH_RE = /^images\/profile-[A-Za-z0-9._-]{1,200}\.(jpe?g|png|webp)$/i;

router.use(requireAuth);

// GET /api/profile/photo
router.get("/photo", async (req, res) => {
  try {
    res.json({ photo_path: await db.getUserPhoto(req.user.username) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// A user's own photos are named profile-<their username slug>-<id>.<ext>
// (see routes/images.js), so this tells their photos apart from others'.
function isOwnPhoto(photoPath, username) {
  return Boolean(photoPath) && photoPath.startsWith(`images/profile-${slugify(username)}-`);
}

// Deletes a replaced/removed profile photo from GitHub and this server's disk.
// Failures are only logged: the new photo is already saved.
async function deleteOldPhoto(photoPath, username) {
  const filename = photoPath.slice("images/".length);
  try {
    fs.unlinkSync(path.join(imagesDir, filename));
  } catch (err) {
    if (err.code !== "ENOENT") console.error("Could not delete local photo:", err.message);
  }
  if (github.isConfigured()) {
    try {
      await github.deleteImage(filename, username, "profile");
    } catch (err) {
      console.error("Could not delete old profile photo from GitHub:", err.message);
    }
  }
}

// PUT /api/profile/photo { photo_path }   (null or "" removes the photo)
// The previous photo is deleted from GitHub once the new one is saved.
router.put("/photo", async (req, res) => {
  const username = req.user.username;
  const photoPath = req.body.photo_path ? String(req.body.photo_path) : null;
  if (
    photoPath &&
    (!PROFILE_PATH_RE.test(photoPath) || photoPath.includes("..") || !isOwnPhoto(photoPath, username))
  ) {
    return res.status(400).json({ error: "Invalid photo." });
  }
  try {
    const oldPath = await db.getUserPhoto(username);
    await db.setUserPhoto(username, photoPath);
    res.json({ photo_path: photoPath });

    if (oldPath && oldPath !== photoPath && PROFILE_PATH_RE.test(oldPath) && isOwnPhoto(oldPath, username)) {
      deleteOldPhoto(oldPath, username);
    }
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

module.exports = router;
