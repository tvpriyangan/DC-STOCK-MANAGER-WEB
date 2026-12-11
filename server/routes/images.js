// routes/images.js
// GET  /api/images         - image files in public/images, for the
//                            Add/Update Product dropdown (local disk plus
//                            anything uploaded to GitHub since the last deploy)
// POST /api/images/upload  - any logged-in user: a photo taken/picked in the app is
//                            saved to public/images in the GitHub repo and on
//                            this server's disk, and its path is returned.
//                            Tool photos (kind=tool) are named tool-<name>-....
//                            Profile photos (kind=profile) are named
//                            profile-<username>-....
//
// serveFromGitHub is used by server.js for /images/<file> requests that the
// static folder can't answer (a photo uploaded after the last deploy).

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const requireAuth = require('../middleware/requireAuth');
const github = require('../githubImages');

const imagesDir = path.join(__dirname, '..', '..', 'public', 'images');
const validExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'];
const mimeByExt = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
};
const uploadMime = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

// The browser shrinks photos to ~100-300 KB before sending; 3 MB is a
// generous ceiling for anything that slips through uncompressed.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024 } });

function isSafeImageName(name) {
  return (
    typeof name === 'string' &&
    !name.includes('/') && !name.includes('\\') && !name.startsWith('.') &&
    validExt.includes(path.extname(name).toLowerCase())
  );
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'product';
}

router.get('/', requireAuth, async (req, res) => {
  try {
    fs.mkdirSync(imagesDir, { recursive: true });
    const names = new Set(fs.readdirSync(imagesDir));

    if (github.isConfigured()) {
      try {
        (await github.listImages()).forEach((n) => names.add(n));
      } catch (err) {
        console.error('Could not list GitHub images:', err.message);
      }
    }

    // Profile photos are people, not products: keep them out of this list.
    res.json([...names].filter((n) => isSafeImageName(n) && !n.startsWith('profile-')).sort((a, b) => a.localeCompare(b)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

router.post('/upload', requireAuth, (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Image is too large (max 3 MB).' : 'Could not read the image.';
      return res.status(400).json({ error: msg });
    }
    next();
  });
}, async (req, res) => {
  if (!github.isConfigured()) {
    return res.status(503).json({
      error: 'Image upload is not set up yet: add GITHUB_TOKEN to the server settings.',
    });
  }
  if (!req.file) {
    return res.status(400).json({ error: 'Please choose an image.' });
  }
  const ext = uploadMime[req.file.mimetype];
  if (!ext) {
    return res.status(400).json({ error: 'Only JPG, PNG or WebP images can be uploaded.' });
  }

  const kind = ['tool', 'profile'].includes(req.body.kind) ? req.body.kind : 'product';
  const baseName =
    kind === 'tool' ? 'tool-' + slugify(req.body.tool_name)
    : kind === 'profile' ? 'profile-' + slugify(req.user.username)
    : slugify(req.body.product_name);
  const filename = `${baseName}-${Date.now().toString(36)}${ext}`;

  try {
    await github.commitImage(filename, req.file.buffer, req.user.username, kind);
    github.forgetListCache();

    // Also keep a copy on this server so it shows at once, without a redeploy.
    try {
      fs.mkdirSync(imagesDir, { recursive: true });
      fs.writeFileSync(path.join(imagesDir, filename), req.file.buffer);
    } catch (err) {
      console.error('Could not cache uploaded image locally:', err.message);
    }

    res.status(201).json({ image_path: 'images/' + filename });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: 'Could not save the image to GitHub. Please try again.' });
  }
});

// Fallback for /images/<file>: fetch it from GitHub, keep a local copy, serve it.
async function serveFromGitHub(req, res, next) {
  const name = req.params.name;
  if (!github.isConfigured() || !isSafeImageName(name)) return next();

  try {
    const buffer = await github.fetchImage(name);
    if (!buffer) return next();
    try {
      fs.writeFileSync(path.join(imagesDir, name), buffer);
    } catch (err) {
      console.error('Could not cache image locally:', err.message);
    }
    res.set('Content-Type', mimeByExt[path.extname(name).toLowerCase()]);
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(buffer);
  } catch (err) {
    console.error(err);
    next();
  }
}

module.exports = router;
module.exports.serveFromGitHub = serveFromGitHub;
module.exports.slugify = slugify;
module.exports.imagesDir = imagesDir;
