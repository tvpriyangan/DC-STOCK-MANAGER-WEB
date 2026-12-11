// githubImages.js
// Saves product photos into the repo's public/images folder through the
// GitHub Contents API, so pictures taken in the web app live in GitHub next
// to the rest of the images (not in the database, and not only on the
// host's disk, which is wiped on every redeploy).
//
// Needs these env vars on the host:
//   GITHUB_TOKEN   fine-grained token, this repo only, "Contents: Read and write"
//   GITHUB_REPO    owner/name            (default tvpriyangan/DC-STOCK-MANAGER-WEB)
//   GITHUB_BRANCH  branch to commit to   (default main)

const REPO = process.env.GITHUB_REPO || 'tvpriyangan/DC-STOCK-MANAGER-WEB';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const IMAGES_PATH = 'public/images';
// Each upload is its own commit. These tags tell Render / most CI not to
// rebuild for it: the running server already has the file and serves it.
const SKIP_DEPLOY_TAG = '[skip render] [skip ci]';

function isConfigured() {
  return Boolean(process.env.GITHUB_TOKEN);
}

function apiUrl(filename) {
  return `https://api.github.com/repos/${REPO}/contents/${IMAGES_PATH}/${encodeURIComponent(filename)}`;
}

function headers(extra = {}) {
  return {
    Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'dc-stock-manager',
    ...extra,
  };
}

// Creates public/images/<filename> in the repo. Filenames are always new
// (they carry a timestamp), so no existing file is ever overwritten.
// kind: 'product' or 'tool', for the commit message.
async function commitImage(filename, buffer, username, kind = 'product') {
  const res = await fetch(apiUrl(filename), {
    method: 'PUT',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      message: `Add ${kind} image ${filename} (uploaded by ${username}) ${SKIP_DEPLOY_TAG}`,
      content: buffer.toString('base64'),
      branch: BRANCH,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub upload failed (${res.status}): ${text.slice(0, 300)}`);
  }
}

// Raw bytes of public/images/<filename> from the repo, or null if missing.
async function fetchImage(filename) {
  const res = await fetch(`${apiUrl(filename)}?ref=${encodeURIComponent(BRANCH)}`, {
    headers: headers({ Accept: 'application/vnd.github.raw+json' }),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub fetch failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

// Filenames in public/images on GitHub, cached for a minute.
let listCache = { at: 0, files: [] };
async function listImages() {
  if (Date.now() - listCache.at < 60 * 1000) return listCache.files;
  const res = await fetch(
    `https://api.github.com/repos/${REPO}/contents/${IMAGES_PATH}?ref=${encodeURIComponent(BRANCH)}`,
    { headers: headers() }
  );
  if (!res.ok) throw new Error(`GitHub list failed (${res.status})`);
  const items = await res.json();
  listCache = { at: Date.now(), files: items.filter((i) => i.type === 'file').map((i) => i.name) };
  return listCache.files;
}

function forgetListCache() {
  listCache = { at: 0, files: [] };
}

// Deletes public/images/<filename> from the repo (one commit). Returns false
// if the file was already gone. GitHub needs the file's current sha to delete.
async function deleteImage(filename, username, kind = 'product') {
  const meta = await fetch(`${apiUrl(filename)}?ref=${encodeURIComponent(BRANCH)}`, { headers: headers() });
  if (meta.status === 404) return false;
  if (!meta.ok) throw new Error(`GitHub lookup failed (${meta.status})`);
  const { sha } = await meta.json();

  const res = await fetch(apiUrl(filename), {
    method: 'DELETE',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      message: `Delete old ${kind} image ${filename} (replaced by ${username}) ${SKIP_DEPLOY_TAG}`,
      sha,
      branch: BRANCH,
    }),
  });
  if (res.status === 404) return false;
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub delete failed (${res.status}): ${text.slice(0, 300)}`);
  }
  forgetListCache();
  return true;
}

module.exports = { isConfigured, commitImage, fetchImage, listImages, forgetListCache, deleteImage };
