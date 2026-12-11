const express = require("express");
const router = express.Router();
const db = require("../dbFunctions");
const requireAuth = require("../middleware/requireAuth");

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

// PUT /api/profile/photo { photo_path }   (null or "" removes the photo)
router.put("/photo", async (req, res) => {
  const photoPath = req.body.photo_path ? String(req.body.photo_path) : null;
  if (photoPath && (!PROFILE_PATH_RE.test(photoPath) || photoPath.includes(".."))) {
    return res.status(400).json({ error: "Invalid photo." });
  }
  try {
    await db.setUserPhoto(req.user.username, photoPath);
    res.json({ photo_path: photoPath });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

module.exports = router;
