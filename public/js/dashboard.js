// dashboard.js
// Mirrors: inventory.py, product_manager.py (inferred from screenshot),
// add_product_dialog.py, update_product_dialog.py, stock_update_dialog.py,
// user_management.py, add_user_dialog.py, edit_user_dialog.py, history_dialog.py

let currentUser = null;
let allProducts = [];
let selectedProductId = null;
let currentCategory = 'All Products';
let allUsers = [];
let selectedUserId = null;

// ================= AUTH GUARD =================
(function checkAuth() {
  const stored = sessionStorage.getItem('dc_user');
  if (!stored) {
    window.location.href = 'index.html';
    return;
  }
  currentUser = JSON.parse(stored);
})();

// Only Admin can add/update/delete products or manage users - everyone
// else can view products and adjust stock only. Enforced again on the
// server (see server/middleware/requireAdmin.js); this just keeps the
// buttons regular staff can't use out of their way.
function applyRolePermissions() {
  const isAdmin = (currentUser.role || '').trim().toLowerCase() === 'admin';
  // Invoice History is shown to everyone; staff just don't get Admin-made invoices.
  // SIM Stock is fully usable by everyone (only Delete is Admin only).
  // Customer Bill and Wifi Numbers are shown to everyone too, but only Admin
  // gets their "Add" buttons (see openCustomerBillModal / openWifiModal).
  // These start hidden in dashboard.html (so staff never see them flash up
  // while the page loads); Admin gets them shown here.
  ['addBtn', 'updateBtn', 'deleteBtn', 'usersBtn', 'valuationBtn', 'runningBtn'].forEach((id) => {
    document.getElementById(id).style.display = isAdmin ? '' : 'none';
  });
}

document.addEventListener('DOMContentLoaded', () => {
  applyRolePermissions();
  initHeader();
  initSidebar();
  initToolbar();
  initStickyActions();
  initProductModal();
  initImageModal();
  initStockModal();
  initHistoryModal();
  initUsersModal();
  initUserFormModal();
  initCustomerBillModal();
  initCustomerBillFormModal();
  initWifiModal();
  initWifiFormModal();
  initSimModal();
  initSimFormModal();
  initRunningModal();
  initToolsModal();
  initToolFormModal();
  initToolPhotos();
  initInvoiceModal();
  initInvoiceHistoryModal();
  initValuationModal();

  loadDashboardCounts();
  loadProducts();
});

// ================= HEADER =================

function initHeader() {
  // Line 1: WELCOME Director & Chief Technician (Priyangan), WELCOME Admin, or WELCOME
  // Technician (everyone who isn't Admin). Only the greeting changes, not
  // what the account is allowed to do.
  // Line 2: Mr.<full name>, unless the name already starts with a title.
  const isAdmin = (currentUser.role || '').trim().toLowerCase() === 'admin';
  const name = (currentUser.full_name || currentUser.username || '').trim();
  const isDirector = /priyangan/i.test(`${currentUser.username || ''} ${currentUser.full_name || ''}`);
  document.getElementById('welcomeText').textContent =
    'WELCOME ' + (isDirector ? 'Director & Chief Technician' : isAdmin ? 'Admin' : 'Technician');
  document.getElementById('welcomeName').textContent =
    /^(mr|mrs|ms|miss|dr)\b\.?/i.test(name) ? name : 'Mr.' + name;

  const now = new Date();
  document.getElementById('dateText').textContent =
    '📅 ' + now.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  document.getElementById('timeText').textContent =
    '🕒 ' + now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

  document.getElementById('logoutBtn').addEventListener('click', () => {
    if (confirm('Do you want to logout?')) {
      sessionStorage.removeItem('dc_user');
      window.location.href = 'index.html';
    }
  });

  document.getElementById('usersBtn').addEventListener('click', openUsersModal);
  initProfilePhoto();
}

// ================= PROFILE PHOTO =================
// A small square photo on the right of the Welcome bar. Each user taps it to
// pick or take their own photo; it is cropped to a square in the browser,
// saved to public/images in the GitHub repo (profile-<username>-<id>.jpg),
// and its path is stored on the user.

function showProfilePhoto(path) {
  const img = document.getElementById('profilePhotoImg');
  const initial = document.getElementById('profilePhotoInitial');
  if (path) {
    img.src = path;
    img.hidden = false;
    initial.hidden = true;
  } else {
    img.hidden = true;
    img.removeAttribute('src');
    initial.hidden = false;
  }
}

// Centre-crops a photo to a square of `size` px and returns a JPEG blob.
function cropSquare(file, size = 320, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - side) / 2;
      const sy = (img.naturalHeight - side) / 2;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Could not process the image.'))),
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image format is not supported. Please use a JPG or PNG photo.'));
    };
    img.src = url;
  });
}

function initProfilePhoto() {
  const btn = document.getElementById('profilePhotoBtn');
  const input = document.getElementById('profilePhotoInput');
  const name = (currentUser.full_name || currentUser.username || '?').trim();
  document.getElementById('profilePhotoInitial').textContent = (name[0] || '?').toUpperCase();

  // If a saved photo can't be loaded, fall back to the initial.
  document.getElementById('profilePhotoImg').addEventListener('error', () => showProfilePhoto(null));

  API.get('/profile/photo')
    .then((r) => showProfilePhoto(r.photo_path))
    .catch(() => {});

  btn.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    btn.classList.add('busy');
    btn.disabled = true;
    try {
      const blob = await cropSquare(file);
      const form = new FormData();
      form.append('kind', 'profile');
      form.append('image', blob, 'profile.jpg');
      const uploaded = await API.post('/images/upload', form, true);
      const saved = await API.put('/profile/photo', { photo_path: uploaded.image_path });
      showProfilePhoto(saved.photo_path);
      setStatus('Profile photo updated.');
    } catch (err) {
      alert('Could not update profile photo: ' + err.message);
    } finally {
      btn.classList.remove('busy');
      btn.disabled = false;
    }
  });
}

// ================= SIDEBAR =================

function initSidebar() {
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebarOverlay');
  const toggle = document.getElementById('menuToggle');

  toggle.addEventListener('click', () => {
    sidebar.classList.add('open');
    overlay.classList.add('open');
  });
  overlay.addEventListener('click', () => {
    sidebar.classList.remove('open');
    overlay.classList.remove('open');
  });

  document.querySelectorAll('#categoryList li').forEach((li) => {
    li.addEventListener('click', () => {
      document.querySelectorAll('#categoryList li').forEach((x) => x.classList.remove('active'));
      li.classList.add('active');
      currentCategory = li.dataset.category;
      loadProducts();
      sidebar.classList.remove('open');
      overlay.classList.remove('open');
    });
  });
}

// ================= DASHBOARD COUNTS =================

async function loadDashboardCounts() {
  try {
    const counts = await API.get('/products/dashboard/counts');
    document.getElementById('statTotalProducts').textContent = counts.total_products;
    document.getElementById('statTotalStock').textContent = counts.total_stock;
    document.getElementById('statLowStock').textContent = counts.low_stock;
    document.getElementById('statOutOfStock').textContent = counts.out_of_stock;
    document.getElementById('valuationHeaderValue').textContent = formatRs(counts.total_value);
  } catch (err) {
    setStatus('Could not load dashboard counts: ' + err.message);
  }
}

// ================= STOCK VALUATION =================
// Full worth of everything currently in stock (price x quantity on hand).
// The header pill shows the grand total; tapping it opens a per-category
// breakdown. Refreshed alongside the dashboard counts whenever stock,
// prices or the catalog change.

function initValuationModal() {
  const overlay = document.getElementById('valuationModal');
  document.getElementById('valuationBtn').addEventListener('click', openValuationModal);
  document.getElementById('valuationCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));
}

async function openValuationModal() {
  const tbody = document.getElementById('valuationTableBody');
  const errorText = document.getElementById('valuationError');
  errorText.textContent = '';
  tbody.innerHTML = '<tr><td colspan="4">Loading...</td></tr>';
  document.getElementById('valuationModal').classList.add('open');

  try {
    const data = await API.get('/products/dashboard/valuation');
    tbody.innerHTML = '';

    data.categories.forEach((c) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${escapeHtml(c.category)}</td>
        <td>${c.product_count}</td>
        <td>${c.total_stock}</td>
        <td>${formatRs(c.category_value)}</td>
      `;
      tbody.appendChild(tr);
    });

    if (data.categories.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4">No products yet.</td></tr>';
    }

    document.getElementById('valuationGrandProducts').textContent = data.total_products;
    document.getElementById('valuationGrandStock').textContent = data.total_stock;
    document.getElementById('valuationGrandValue').textContent = formatRs(data.total_value);
    document.getElementById('valuationHeaderValue').textContent = formatRs(data.total_value);
  } catch (err) {
    tbody.innerHTML = '';
    errorText.textContent = err.message;
  }
}

// ================= PRODUCT TABLE =================

async function loadProducts() {
  try {
    const query = currentCategory === 'All Products' ? '' : `?category=${encodeURIComponent(currentCategory)}`;
    allProducts = sortForDisplay(await API.get('/products' + query));
    renderProductTable(allProducts);
    setStatus(currentCategory === 'All Products' ? 'All Products Loaded' : `Filtered: ${currentCategory}`);
  } catch (err) {
    setStatus('Error loading products: ' + err.message);
  }
}

// Some categories get a custom item order instead of plain alphabetical.
// Each entry is checked in order against the product name; unmatched
// items fall into a final "others" group (alphabetical). Categories not
// listed here are left in their existing (server-sorted) order.
const CATEGORY_GROUP_MATCHERS = {
  CCTV: [
    /\bdvr\b/i,
    /\b20m\b/i,
    /\b40m\b/i,
    /rotation/i,
    /wifi/i,
  ],
  Cables: [
    /cat\s*6/i,
    /3c2v/i,
    /\btt\b/i,
    /1\.4/i,
  ],
};

function categoryGroupRank(category, productName) {
  const matchers = CATEGORY_GROUP_MATCHERS[category];
  if (!matchers) return -1;
  const idx = matchers.findIndex((re) => re.test(productName));
  return idx === -1 ? matchers.length : idx;
}

function sortForDisplay(rows) {
  return [...rows].sort((a, b) => {
    if (a.category === b.category && CATEGORY_GROUP_MATCHERS[a.category]) {
      const rankDiff = categoryGroupRank(a.category, a.product_name) - categoryGroupRank(b.category, b.product_name);
      if (rankDiff !== 0) return rankDiff;
      return a.product_name.localeCompare(b.product_name);
    }
    return 0;
  });
}

function renderProductTable(rows) {
  const tbody = document.getElementById('productTableBody');
  const empty = document.getElementById('emptyState');
  tbody.innerHTML = '';

  if (rows.length === 0) {
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';

  rows.forEach((p) => {
    const tr = document.createElement('tr');
    tr.dataset.id = p.id;
    if (p.id === selectedProductId) tr.classList.add('selected');

    tr.innerHTML = `
      <td>${p.id}</td>
      <td>${escapeHtml(p.category)}</td>
      <td>${escapeHtml(p.product_name)}</td>
      <td>${escapeHtml(p.condition)}</td>
      <td>${Number(p.price).toFixed(2)}</td>
      <td>${p.stock_count}</td>
      <td>${escapeHtml(p.created_by)}</td>
    `;
    tr.addEventListener('click', () => selectProduct(p.id));
    tbody.appendChild(tr);
  });
}

function selectProduct(id) {
  selectedProductId = id;
  document.querySelectorAll('#productTableBody tr').forEach((tr) => {
    tr.classList.toggle('selected', Number(tr.dataset.id) === id);
  });
  renderProductDetails(allProducts.find((p) => p.id === id));
}

function renderProductDetails(p) {
  const rows = document.getElementById('detailRows');
  const img = document.getElementById('detailImage');
  const noImg = document.getElementById('detailNoImage');

  if (!p) {
    rows.innerHTML = '<p class="detail-placeholder">Tap a product row to see details here.</p>';
    img.style.display = 'none';
    noImg.style.display = 'block';
    return;
  }

  if (p.image_path) {
    img.src = p.image_path;
    img.style.display = 'block';
    noImg.style.display = 'none';
  } else {
    img.style.display = 'none';
    noImg.style.display = 'block';
  }

  let stockClass = 'stock-ok';
  let stockLabel = `🟢 ${p.stock_count} Available`;
  if (p.stock_count === 0) {
    stockClass = 'stock-out';
    stockLabel = '🔴 Out of Stock';
  } else if (p.stock_count <= 5) {
    stockClass = 'stock-low';
    stockLabel = `🟠 ${p.stock_count} Low Stock`;
  }

  rows.innerHTML = `
    <p>Category : ${escapeHtml(p.category)}</p>
    <p>Product : ${escapeHtml(p.product_name)}</p>
    <p>Condition : ${escapeHtml(p.condition)}</p>
    <p>Price : Rs. ${Number(p.price).toFixed(2)}</p>
    <p>Stock : <span class="${stockClass}">${stockLabel}</span></p>
    <p>Created By : ${escapeHtml(p.created_by)}</p>
  `;
}

function getSelectedProduct() {
  return allProducts.find((p) => p.id === selectedProductId);
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function setStatus(text) {
  document.getElementById('statusBar').textContent = text;
}

// ================= TOOLBAR =================

// Once the main toolbar scrolls out of view, show a small fixed bar with
// just Update / Delete / Stock. Admin sees all three; other users only see
// Stock, because Update/Delete are hidden for them in applyRolePermissions.
function initStickyActions() {
  const bar = document.getElementById('stickyActions');
  const toolbar = document.querySelector('.toolbar');
  const header = document.querySelector('.app-header');
  const buttons = bar.querySelectorAll('[data-target]');

  buttons.forEach((btn) => {
    const twin = document.getElementById(btn.dataset.target);
    btn.style.display = twin.style.display === 'none' ? 'none' : '';
    btn.addEventListener('click', () => twin.click());
  });

  let ticking = false;
  const update = () => {
    ticking = false;
    const show = toolbar.getBoundingClientRect().bottom <= header.offsetHeight;
    bar.classList.toggle('show', show);
    bar.setAttribute('aria-hidden', show ? 'false' : 'true');
  };
  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();
}

function initToolbar() {
  document.getElementById('addBtn').addEventListener('click', openAddProductModal);

  document.getElementById('updateBtn').addEventListener('click', () => {
    const p = getSelectedProduct();
    if (!p) return alert('Please select a product first.');
    openUpdateProductModal(p);
  });

  document.getElementById('deleteBtn').addEventListener('click', async () => {
    const p = getSelectedProduct();
    if (!p) return alert('Please select a product first.');
    if (!confirm(`Delete "${p.product_name}"? This cannot be undone.`)) return;

    try {
      await API.delete('/products/' + p.id);
      selectedProductId = null;
      await loadProducts();
      await loadDashboardCounts();
      renderProductDetails(null);
      setStatus('Product deleted.');
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById('imageBtn').addEventListener('click', () => {
    const p = getSelectedProduct();
    if (!p) return alert('Please select a product first.');
    openImageModal(p);
  });

  document.getElementById('stockBtn').addEventListener('click', () => {
    const p = getSelectedProduct();
    if (!p) return alert('Please select a product first.');
    openStockModal(p);
  });

  document.getElementById('historyBtn').addEventListener('click', openHistoryModal);

  document.getElementById('outOfStockBtn').addEventListener('click', async () => {
    try {
      const rows = await API.get('/products/out-of-stock');
      renderProductTable(rows);
      setStatus(`${rows.length} Out-of-Stock Product(s)`);
    } catch (err) {
      alert(err.message);
    }
  });

  const searchInput = document.getElementById('searchInput');
  let searchTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      const keyword = searchInput.value.trim();
      if (!keyword) return loadProducts();
      try {
        const rows = await API.get('/products/search?q=' + encodeURIComponent(keyword));
        renderProductTable(rows);
        setStatus(`${rows.length} Product(s) Found`);
      } catch (err) {
        setStatus('Search error: ' + err.message);
      }
    }, 300);
  });
}

// ================= PRODUCT PHOTO PICKER =================
// Shared by the Add/Update Product form (Admin) and the Product Image
// window (everyone): a dropdown of existing images plus Take Photo /
// Upload Image buttons. A new photo is shrunk in the browser and only
// uploaded when the person presses Save, so cancelling leaves no stray file.

// Shrinks a photo to at most 1000px on its longest side as a JPEG (~100-250 KB),
// so 100+ product photos stay small in the GitHub repo.
function compressImage(file, maxSide = 1000, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; // transparent PNGs get a white background, not black
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Could not process the image.'))),
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image format is not supported. Please use a JPG or PNG photo.'));
    };
    img.src = url;
  });
}

// prefix: element id prefix, e.g. 'product' -> productImageSelect,
// productTakePhotoBtn, productChoosePhotoBtn, productTakePhotoInput,
// productChoosePhotoInput, productImagePreviewImg, productImagePreviewText.
function createPhotoPicker(prefix, errorEl) {
  const el = (name) => document.getElementById(prefix + name);
  const select = el('ImageSelect');
  const previewImg = el('ImagePreviewImg');
  const previewText = el('ImagePreviewText');
  const takeInput = el('TakePhotoInput');
  const chooseInput = el('ChoosePhotoInput');
  let pending = null; // { blob, previewUrl }

  function clearPending() {
    if (pending) URL.revokeObjectURL(pending.previewUrl);
    pending = null;
  }

  function refreshPreview() {
    const src = pending ? pending.previewUrl : select.value;
    previewImg.style.display = src ? 'block' : 'none';
    previewText.style.display = src ? 'none' : 'block';
    if (src) previewImg.src = src;
  }

  async function loadOptions() {
    let files = [];
    try {
      files = await API.get('/images');
    } catch (err) {
      files = [];
    }
    const current = select.value;
    select.innerHTML = '<option value="">-- No Image --</option>';
    files.forEach((filename) => {
      const opt = document.createElement('option');
      opt.value = 'images/' + filename;
      opt.textContent = filename;
      select.appendChild(opt);
    });
    select.value = current || '';
  }

  async function onFileChosen(input) {
    const file = input.files && input.files[0];
    input.value = ''; // let the same file be picked again later
    if (!file) return;
    errorEl.textContent = '';
    try {
      const blob = await compressImage(file);
      clearPending();
      pending = { blob, previewUrl: URL.createObjectURL(blob) };
      select.value = '';
      refreshPreview();
      setStatus(`New photo ready (${Math.round(blob.size / 1024)} KB). Press Save to upload it.`);
    } catch (err) {
      errorEl.textContent = err.message;
    }
  }

  select.addEventListener('change', () => {
    clearPending(); // picking an existing image replaces a new photo
    refreshPreview();
  });
  el('TakePhotoBtn').addEventListener('click', () => takeInput.click());
  el('ChoosePhotoBtn').addEventListener('click', () => chooseInput.click());
  takeInput.addEventListener('change', () => onFileChosen(takeInput));
  chooseInput.addEventListener('change', () => onFileChosen(chooseInput));

  return {
    // Resets the picker to show imagePath (or nothing) when a form opens.
    async reset(imagePath) {
      clearPending();
      await loadOptions();
      select.value = imagePath || '';
      if (imagePath && select.value !== imagePath) {
        // Path not in the folder list (e.g. an old full URL): still keep it.
        const opt = document.createElement('option');
        opt.value = opt.textContent = imagePath;
        select.appendChild(opt);
        select.value = imagePath;
      }
      refreshPreview();
    },
    clear: clearPending,
    // Uploads a new photo if there is one; returns the image path to save.
    async resolvePath(productName) {
      if (!pending) return select.value;
      setStatus('Uploading photo...');
      const form = new FormData();
      form.append('product_name', productName);
      form.append('image', pending.blob, 'photo.jpg');
      let result;
      try {
        result = await API.post('/images/upload', form, true);
      } catch (err) {
        throw new Error('Photo upload failed: ' + err.message);
      }
      clearPending();
      // Keep the new image selected if Save fails afterwards and is retried.
      await loadOptions();
      if (select.value !== result.image_path) {
        const opt = document.createElement('option');
        opt.value = result.image_path;
        opt.textContent = result.image_path.replace(/^images\//, '');
        select.appendChild(opt);
      }
      select.value = result.image_path;
      refreshPreview();
      return result.image_path;
    },
  };
}

// ================= ADD / UPDATE PRODUCT MODAL =================

let productPhotoPicker;

function initProductModal() {
  const overlay = document.getElementById('productModal');
  const form = document.getElementById('productForm');
  const errorText = document.getElementById('productFormError');
  productPhotoPicker = createPhotoPicker('product', errorText);

  document.getElementById('productCancelBtn').addEventListener('click', () => {
    productPhotoPicker.clear();
    overlay.classList.remove('open');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorText.textContent = '';

    const id = document.getElementById('productId').value;
    const payload = {
      category: document.getElementById('productCategory').value,
      product_name: document.getElementById('productName').value.trim(),
      condition: document.getElementById('productCondition').value,
      price: document.getElementById('productPrice').value,
      stock_count: document.getElementById('productStock').value,
      created_by: document.getElementById('productCreatedBy').value || 'Admin'
    };

    if (!id) {
      payload.comment = document.getElementById('productComment').value.trim();
      if (!payload.comment) {
        errorText.textContent = 'Please enter a comment.';
        return;
      }
    }

    const saveBtn = form.querySelector('button[type="submit"]');
    saveBtn.disabled = true;
    try {
      payload.image_path = await productPhotoPicker.resolvePath(payload.product_name);

      if (id) {
        await API.put('/products/' + id, payload);
        setStatus('Product updated successfully.');
      } else {
        await API.post('/products', payload);
        setStatus('Product added successfully.');
      }
      overlay.classList.remove('open');
      await loadProducts();
      await loadDashboardCounts();
    } catch (err) {
      errorText.textContent = err.message;
      setStatus('Ready');
    } finally {
      saveBtn.disabled = false;
    }
  });
}

async function openAddProductModal() {
  document.getElementById('productModalTitle').textContent = 'ADD NEW PRODUCT';
  document.getElementById('productForm').reset();
  document.getElementById('productId').value = '';
  document.getElementById('productFormError').textContent = '';
  document.getElementById('productCommentWrap').hidden = false;
  await productPhotoPicker.reset('');
  document.getElementById('productModal').classList.add('open');
}

async function openUpdateProductModal(p) {
  document.getElementById('productModalTitle').textContent = 'UPDATE PRODUCT';
  document.getElementById('productId').value = p.id;
  document.getElementById('productCategory').value = p.category;
  document.getElementById('productName').value = p.product_name;
  document.getElementById('productCondition').value = p.condition;
  document.getElementById('productPrice').value = p.price;
  document.getElementById('productStock').value = p.stock_count;
  document.getElementById('productCreatedBy').value = p.created_by;
  document.getElementById('productFormError').textContent = '';
  document.getElementById('productCommentWrap').hidden = true;
  await productPhotoPicker.reset(p.image_path);
  document.getElementById('productModal').classList.add('open');
}

// ================= PRODUCT IMAGE MODAL (all users) =================
// Lets any logged-in user set just a product's photo. Staff can't open
// Update (price/stock are Admin only), so this is their way to add images.

let imagePhotoPicker;

function initImageModal() {
  const overlay = document.getElementById('imageModal');
  const form = document.getElementById('imageForm');
  const errorText = document.getElementById('imageFormError');
  imagePhotoPicker = createPhotoPicker('image', errorText);

  document.getElementById('imageCancelBtn').addEventListener('click', () => {
    imagePhotoPicker.clear();
    overlay.classList.remove('open');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorText.textContent = '';
    const id = document.getElementById('imageProductId').value;
    const name = document.getElementById('imageProductName').value;

    const saveBtn = form.querySelector('button[type="submit"]');
    saveBtn.disabled = true;
    try {
      const image_path = await imagePhotoPicker.resolvePath(name);
      await API.put('/products/' + id + '/image', { image_path });
      setStatus('Product image updated.');
      overlay.classList.remove('open');
      await loadProducts();
    } catch (err) {
      errorText.textContent = err.message;
      setStatus('Ready');
    } finally {
      saveBtn.disabled = false;
    }
  });
}

async function openImageModal(p) {
  document.getElementById('imageProductId').value = p.id;
  document.getElementById('imageProductName').value = p.product_name;
  document.getElementById('imageFormError').textContent = '';
  await imagePhotoPicker.reset(p.image_path);
  document.getElementById('imageModal').classList.add('open');
}

// ================= STOCK UPDATE MODAL =================

function initStockModal() {
  const overlay = document.getElementById('stockModal');
  const form = document.getElementById('stockForm');
  document.getElementById('stockCancelBtn').addEventListener('click', () => overlay.classList.remove('open'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorText = document.getElementById('stockFormError');
    errorText.textContent = '';

    const p = getSelectedProduct();
    if (!p) return;

    const qty = parseInt(document.getElementById('stockQuantity').value);
    const operation = document.querySelector('input[name="stockOp"]:checked').value;
    const comment = document.getElementById('stockComment').value.trim();
    if (!comment) {
      errorText.textContent = 'Please enter a comment.';
      return;
    }

    try {
      await API.put(`/products/${p.id}/stock`, {
        operation,
        quantity: qty,
        comment,
        username: currentUser.username
      });
      overlay.classList.remove('open');
      await loadProducts();
      await loadDashboardCounts();
      setStatus('Stock updated successfully.');
    } catch (err) {
      errorText.textContent = err.message;
    }
  });
}

function openStockModal(p) {
  document.getElementById('stockProductName').value = p.product_name;
  document.getElementById('stockCurrentStock').value = p.stock_count;
  document.getElementById('stockQuantity').value = 1;
  document.getElementById('stockComment').value = '';
  document.querySelector('input[name="stockOp"][value="IN"]').checked = true;
  document.getElementById('stockFormError').textContent = '';
  document.getElementById('stockModal').classList.add('open');
}

// ================= HISTORY MODAL =================

function initHistoryModal() {
  const overlay = document.getElementById('historyModal');
  document.getElementById('historyCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));

  const search = document.getElementById('historySearch');
  const type = document.getElementById('historyType');
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(loadHistory, 250);
  });
  type.addEventListener('change', loadHistory);

  document.getElementById('historyNoticeClose').addEventListener('click', () => {
    const notice = document.getElementById('historyNotice');
    localStorage.setItem('dc_history_notice', notice.dataset.milestone);
    notice.hidden = true;
  });
  window.addEventListener('resize', placeHistoryNotice);
  checkHistoryCount();
}

// Says "You reached 500 history" under the History button, then again at
// 1,000, 1,500... Closing it hides it on this device until the next 500.
// Only a message: history rows are never deleted.
const HISTORY_NOTICE_EVERY = 500;

async function checkHistoryCount() {
  try {
    const { total } = await API.get('/activity/count');
    document.getElementById('historySaved').textContent =
      `💾 ${total.toLocaleString()} history rows saved in total. Nothing is deleted.`;
    const milestone = Math.floor(total / HISTORY_NOTICE_EVERY) * HISTORY_NOTICE_EVERY;
    const notice = document.getElementById('historyNotice');
    notice.hidden = milestone <= Number(localStorage.getItem('dc_history_notice') || 0);
    notice.dataset.milestone = milestone;
    document.getElementById('historyNoticeText').textContent = `You reached ${milestone.toLocaleString()} history`;
    placeHistoryNotice();
  } catch (err) {
    console.error('Could not count history:', err.message); // only a message - the app works without it
  }
}

function placeHistoryNotice() {
  const notice = document.getElementById('historyNotice');
  if (notice.hidden) return;
  const header = document.querySelector('.app-header').getBoundingClientRect();
  const btn = document.getElementById('historyBtn').getBoundingClientRect();
  const center = btn.left - header.left + btn.width / 2;
  const left = Math.max(8, Math.min(center - notice.offsetWidth / 2, header.width - notice.offsetWidth - 8));
  notice.style.left = left + 'px';
  notice.style.top = btn.bottom - header.top + 8 + 'px';
  notice.style.setProperty('--arrow-x', center - left + 'px');
}

// Opens with the main search bar's text (or the selected product's name)
// already in the history search, so you can go straight to an item's history.
async function openHistoryModal() {
  const mainKeyword = document.getElementById('searchInput').value.trim();
  const selected = getSelectedProduct();
  document.getElementById('historySearch').value = mainKeyword || (selected ? selected.product_name : '');
  document.getElementById('historyType').value = '';
  document.getElementById('historyModal').classList.add('open');
  checkHistoryCount();
  await loadHistory();
}

// "Stock OUT : Name (10 → 7) | Comment: ..." → 3
function usedQtyFromActivity(activity) {
  const main = (activity || '').split(' | Comment: ')[0];
  const m = /^Stock OUT :.*\((\d+)\s*→\s*(\d+)\)\s*$/.exec(main);
  return m ? Number(m[1]) - Number(m[2]) : null;
}

let historyRequestId = 0;

async function loadHistory() {
  const keyword = document.getElementById('historySearch').value.trim();
  const type = document.getElementById('historyType').value;
  const requestId = ++historyRequestId;
  try {
    const params = new URLSearchParams({ limit: 1000 });
    if (keyword) params.set('q', keyword);
    if (type) params.set('type', type);
    const rows = await API.get('/activity?' + params.toString());
    if (requestId !== historyRequestId) return; // a newer search has started

    const tbody = document.getElementById('historyTableBody');
    tbody.innerHTML = '';
    let totalUsed = 0;
    rows.forEach((r) => {
      const tr = document.createElement('tr');
      const when = new Date(r.created_at).toLocaleString();
      const used = usedQtyFromActivity(r.activity);
      if (used !== null) totalUsed += used;
      const usedBadge = used !== null ? ` <span class="used-badge">Used ${used}</span>` : '';
      tr.innerHTML = `<td>${escapeHtml(when)}</td><td>${escapeHtml(r.username)}</td><td>${escapeHtml(r.activity)}${usedBadge}</td>`;
      tbody.appendChild(tr);
    });

    let text = keyword || type
      ? `Showing ${rows.length} Result(s)`
      : `Showing Last ${rows.length} Activities`;
    if (type === 'used') text += ` · Total Used: ${totalUsed}`;
    document.getElementById('historyTotal').textContent = text;
  } catch (err) {
    alert(err.message);
  }
}

// ================= USER MANAGEMENT MODAL =================

function initUsersModal() {
  const overlay = document.getElementById('usersModal');
  document.getElementById('usersCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));

  document.getElementById('userAddBtn').addEventListener('click', openAddUserModal);

  document.getElementById('userEditBtn').addEventListener('click', () => {
    if (!selectedUserId) return alert('Please select a user.');
    openEditUserModal(selectedUserId);
  });

  document.getElementById('userBlockBtn').addEventListener('click', async () => {
    if (!selectedUserId) return alert('Please select a user.');
    try {
      await API.patch(`/users/${selectedUserId}/toggle-status`, {});
      await loadUsers();
    } catch (err) {
      alert(err.message);
    }
  });

  document.getElementById('userDeleteBtn').addEventListener('click', async () => {
    if (!selectedUserId) return alert('Please select a user.');
    if (!confirm('Are you sure you want to delete this user?')) return;
    try {
      await API.delete('/users/' + selectedUserId);
      selectedUserId = null;
      await loadUsers();
    } catch (err) {
      alert(err.message);
    }
  });
}

function openUsersModal() {
  document.getElementById('usersModal').classList.add('open');
  loadUsers();
}

async function loadUsers() {
  try {
    allUsers = await API.get('/users');
    const tbody = document.getElementById('userTableBody');
    tbody.innerHTML = '';
    allUsers.forEach((u) => {
      const tr = document.createElement('tr');
      tr.dataset.id = u.id;
      if (u.id === selectedUserId) tr.classList.add('selected');
      tr.innerHTML = `<td>${u.id}</td><td>${escapeHtml(u.full_name)}</td><td>${escapeHtml(u.username)}</td><td>${escapeHtml(u.role)}</td><td>${escapeHtml(u.status)}</td>`;
      tr.addEventListener('click', () => {
        selectedUserId = u.id;
        document.querySelectorAll('#userTableBody tr').forEach((x) => x.classList.remove('selected'));
        tr.classList.add('selected');
      });
      tbody.appendChild(tr);
    });
  } catch (err) {
    alert(err.message);
  }
}

// ================= ADD / EDIT USER MODAL =================

function initUserFormModal() {
  const overlay = document.getElementById('userFormModal');
  const form = document.getElementById('userForm');
  document.getElementById('userFormCancelBtn').addEventListener('click', () => overlay.classList.remove('open'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorText = document.getElementById('userFormError');
    errorText.textContent = '';

    const id = document.getElementById('userId').value;
    const payload = {
      full_name: document.getElementById('userFullName').value.trim(),
      username: document.getElementById('userUsername').value.trim(),
      password: document.getElementById('userPassword').value,
      role: document.getElementById('userRole').value,
      status: document.getElementById('userStatus').value
    };

    try {
      if (id) {
        await API.put('/users/' + id, payload);
      } else {
        await API.post('/users', payload);
      }
      overlay.classList.remove('open');
      await loadUsers();
    } catch (err) {
      errorText.textContent = err.message;
    }
  });
}

function openAddUserModal() {
  document.getElementById('userFormTitle').textContent = 'ADD USER';
  document.getElementById('userForm').reset();
  document.getElementById('userId').value = '';
  document.getElementById('userFormError').textContent = '';
  document.getElementById('userFormModal').classList.add('open');
}

function setSelectLoose(id, value, fallback) {
  const select = document.getElementById(id);
  const want = String(value || '').trim().toLowerCase();
  const match = [...select.options].find((o) => o.value.toLowerCase() === want);
  select.value = match ? match.value : fallback;
}

function openEditUserModal(id) {
  const u = allUsers.find((x) => x.id === id);
  if (!u) return;
  document.getElementById('userFormTitle').textContent = 'EDIT USER';
  document.getElementById('userId').value = u.id;
  document.getElementById('userFullName').value = u.full_name || '';
  document.getElementById('userUsername').value = u.username;
  document.getElementById('userPassword').value = '';
  // Match the dropdowns whatever capitals the stored value has; an unmatched
  // value used to leave them blank and save a blank role.
  setSelectLoose('userRole', u.role, 'User');
  setSelectLoose('userStatus', u.status, 'Active');
  document.getElementById('userFormError').textContent = '';
  document.getElementById('userFormModal').classList.add('open');
}

// ================= CUSTOMER BILL MODAL =================

function initCustomerBillModal() {
  const overlay = document.getElementById('customerBillModal');
  document.getElementById('customerBillCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));

  const search = document.getElementById('customerBillSearch');
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => searchCustomerBills(search.value.trim()), 300);
  });

  document.getElementById('customerBillBtn').addEventListener('click', openCustomerBillModal);
}

function openCustomerBillModal() {
  document.getElementById('customerBillSearch').value = '';
  document.getElementById('customerBillTableBody').innerHTML = '';
  document.getElementById('customerBillEmptyState').style.display = 'none';
  document.getElementById('customerBillTotal').textContent = 'Type a customer name or date to search.';

  // Any user can search; adding bills is Admin only (requireAdmin on POST).
  const isAdmin = (currentUser.role || '').trim().toLowerCase() === 'admin';
  document.getElementById('customerBillAddBtn').style.display = isAdmin ? '' : 'none';

  document.getElementById('customerBillModal').classList.add('open');
  document.getElementById('customerBillSearch').focus();
}

function formatBillDate(dateStr) {
  if (!dateStr) return '—';
  const [year, month, day] = dateStr.split('-');
  const d = new Date(Number(year), Number(month) - 1, Number(day));
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

async function searchCustomerBills(keyword) {
  const tbody = document.getElementById('customerBillTableBody');
  const empty = document.getElementById('customerBillEmptyState');
  const total = document.getElementById('customerBillTotal');

  if (!keyword) {
    tbody.innerHTML = '';
    empty.style.display = 'none';
    total.textContent = 'Type a customer name or date to search.';
    return;
  }

  try {
    const rows = await API.get('/customer-bills/search?q=' + encodeURIComponent(keyword));
    tbody.innerHTML = '';

    if (rows.length === 0) {
      empty.style.display = 'block';
      total.textContent = '';
      return;
    }
    empty.style.display = 'none';

    rows.forEach((r) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${escapeHtml(r.customer_name)}</td><td>${formatBillDate(r.bill_date)}</td>`;
      tbody.appendChild(tr);
    });
    total.textContent = `${rows.length} Result(s)`;
  } catch (err) {
    total.textContent = 'Search error: ' + err.message;
  }
}

// ================= ADD CUSTOMER BILL MODAL =================

function initCustomerBillFormModal() {
  const overlay = document.getElementById('customerBillFormModal');
  const form = document.getElementById('customerBillForm');
  document.getElementById('customerBillFormCancelBtn').addEventListener('click', () => overlay.classList.remove('open'));
  document.getElementById('customerBillAddBtn').addEventListener('click', openCustomerBillFormModal);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorText = document.getElementById('customerBillFormError');
    errorText.textContent = '';

    const payload = {
      customer_name: document.getElementById('cbCustomerName').value.trim(),
      bill_date: document.getElementById('cbBillDate').value
    };

    try {
      await API.post('/customer-bills', payload);
      overlay.classList.remove('open');
      document.getElementById('customerBillSearch').value = payload.customer_name;
      await searchCustomerBills(payload.customer_name);
      setStatus('Customer bill added successfully.');
    } catch (err) {
      errorText.textContent = err.message;
    }
  });
}

function openCustomerBillFormModal() {
  document.getElementById('customerBillForm').reset();
  document.getElementById('cbBillDate').value = new Date().toISOString().slice(0, 10);
  document.getElementById('customerBillFormError').textContent = '';
  document.getElementById('customerBillFormModal').classList.add('open');
}

// ================= RUNNING (MONTHLY ANALYSIS) MODAL =================
// Pick a material, then see its Stock IN (purchase) and Stock OUT (sale)
// quantities month by month, as totals, a line graph and a table.

let runningProducts = [];
let runningData = null;
let runningRequestId = 0; // ignores answers for a material you've already left

function initRunningModal() {
  const overlay = document.getElementById('runningModal');
  document.getElementById('runningBtn').addEventListener('click', openRunningModal);
  document.getElementById('runningCloseBtn').addEventListener('click', () => {
    runningRequestId++;
    overlay.classList.remove('open');
  });
  document.getElementById('runningSearch').addEventListener('input', renderRunningList);
  document.getElementById('runningBackBtn').addEventListener('click', showRunningPicker);
  document.getElementById('runningPeriod').addEventListener('change', renderRunningDetail);
  document.getElementById('runningList').addEventListener('click', (e) => {
    const item = e.target.closest('[data-id]');
    const product = item && runningProducts.find((p) => p.id === Number(item.dataset.id));
    if (product) openRunningDetail(product);
  });
  window.addEventListener('resize', () => {
    if (overlay.classList.contains('open') && runningData) renderRunningDetail();
  });
}

function showRunningPicker() {
  runningRequestId++;
  runningData = null;
  document.getElementById('runningDetail').hidden = true;
  document.getElementById('runningPicker').hidden = false;
}

async function openRunningModal() {
  showRunningPicker();
  const requestId = runningRequestId;
  const total = document.getElementById('runningTotal');
  document.getElementById('runningSearch').value = '';
  document.getElementById('runningList').innerHTML = '';
  total.textContent = 'Loading...';
  document.getElementById('runningModal').classList.add('open');
  try {
    const rows = await API.get('/products');
    if (requestId !== runningRequestId) return;
    runningProducts = rows;
    renderRunningList();
  } catch (err) {
    if (requestId === runningRequestId) total.textContent = 'Error loading materials: ' + err.message;
  }
}

function renderRunningList() {
  const words = document.getElementById('runningSearch').value.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = runningProducts.filter((p) => {
    const text = `${p.category} ${p.product_name}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  document.getElementById('runningList').innerHTML = rows.map((p) => `
    <button type="button" class="running-item" data-id="${p.id}">
      <span class="running-item-name">${escapeHtml(p.product_name)}<small>${escapeHtml(p.category)} · ${escapeHtml(p.condition)}</small></span>
      <span class="running-item-stock">Stock ${p.stock_count}</span>
    </button>`).join('');
  document.getElementById('runningTotal').textContent = rows.length
    ? `${rows.length} material(s) · Tap one to see its monthly analysis`
    : 'No matching materials found.';
}

async function openRunningDetail(product) {
  showRunningPicker();
  const requestId = runningRequestId;
  const message = document.getElementById('runningMessage');
  document.getElementById('runningPicker').hidden = true;
  document.getElementById('runningDetail').hidden = false;
  document.getElementById('runningResults').hidden = true;
  document.getElementById('runningName').textContent = product.product_name;
  document.getElementById('runningMeta').textContent = `${product.category} · ${product.condition}`;
  message.textContent = 'Loading...';
  message.hidden = false;
  document.getElementById('runningModal').querySelector('.modal').scrollTop = 0;
  try {
    const data = await API.get(`/products/${product.id}/monthly`);
    if (requestId !== runningRequestId) return;
    runningData = data;
    renderRunningDetail();
  } catch (err) {
    if (requestId === runningRequestId) message.textContent = 'Error loading analysis: ' + err.message;
  }
}

// Every month from the first stock update to now, including months with no
// movement; limit = how many of the latest months to keep (0 = all).
function runningMonths(data, limit) {
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const byMonth = new Map(data.months.map((m) => [m.month, m]));
  const last = data.months[data.months.length - 1].month;
  const end = last > thisMonth ? last : thisMonth;
  const list = [];
  let closing = null;
  let [year, month] = data.months[0].month.split('-').map(Number);
  for (;;) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (key > end) break;
    const found = byMonth.get(key);
    if (found) closing = found.closing;
    list.push({
      label: new Date(year, month - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }),
      in: found ? found.in : 0,
      out: found ? found.out : 0,
      closing: key === end ? data.product.stock_count : closing
    });
    month++;
    if (month > 12) { month = 1; year++; }
  }
  return limit ? list.slice(-limit) : list;
}

function renderRunningDetail() {
  if (!runningData) return;
  const message = document.getElementById('runningMessage');
  const results = document.getElementById('runningResults');
  if (!runningData.months.length) {
    message.textContent = 'No Stock IN or Stock OUT recorded for this material yet.';
    message.hidden = false;
    results.hidden = true;
    return;
  }
  message.hidden = true;
  results.hidden = false;

  const months = runningMonths(runningData, Number(document.getElementById('runningPeriod').value));
  const shared = runningData.sameNameCount > 1;
  const sum = (key) => months.reduce((t, m) => t + m[key], 0).toLocaleString();
  document.getElementById('runningIn').textContent = sum('in');
  document.getElementById('runningOut').textContent = sum('out');
  document.getElementById('runningStock').textContent = runningData.product.stock_count.toLocaleString();

  // Newest month first in the table; the graph runs oldest to newest.
  document.getElementById('runningTableBody').innerHTML = [...months].reverse().map((m) => `
    <tr><td>${m.label}</td><td>${m.in.toLocaleString()}</td><td>${m.out.toLocaleString()}</td><td>${shared ? '—' : m.closing.toLocaleString()}</td></tr>`).join('');
  document.getElementById('runningNote').textContent =
    (shared ? `⚠️ ${runningData.sameNameCount} products have this same name, so their purchases and sales are added together here. ` : '') +
    'Quantities come from Stock IN and Stock OUT updates. Stock typed in Add or Update Product is not counted as a purchase or sale.';

  drawRunningChart(document.getElementById('runningChart'), months);
}

function drawRunningChart(box, months) {
  const width = Math.max(box.clientWidth, 240);
  const height = 190;
  const pad = { top: 12, right: 24, bottom: 26, left: 40 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  // Round axis step (1, 2, 5, 10, 20...) giving about four grid lines.
  const max = Math.max(1, ...months.map((m) => Math.max(m.in, m.out)));
  const power = Math.pow(10, Math.floor(Math.log10(max / 4)));
  const step = Math.max(1, [1, 2, 5, 10].map((n) => n * power).find((n) => n * 4 >= max));
  const top = Math.ceil(max / step) * step;

  const x = (i) => pad.left + (months.length === 1 ? plotW / 2 : (i * plotW) / (months.length - 1));
  const y = (v) => pad.top + plotH - (v / top) * plotH;

  let grid = '';
  for (let v = 0; v <= top; v += step) {
    grid += `<line class="running-grid" x1="${pad.left}" x2="${width - pad.right}" y1="${y(v)}" y2="${y(v)}"/>
      <text class="running-axis" x="${pad.left - 8}" y="${y(v) + 4}" text-anchor="end">${v.toLocaleString()}</text>`;
  }
  // Skip some month names when they wouldn't fit; the latest always shows.
  const every = Math.ceil(months.length / Math.max(1, Math.floor(plotW / 52)));
  const labels = months.map((m, i) => (months.length - 1 - i) % every ? '' :
    `<text class="running-axis" x="${x(i)}" y="${height - 6}" text-anchor="middle">${m.label.replace(/ \d\d(\d\d)$/, " '$1")}</text>`).join('');
  const series = (key) => `<polyline class="running-line running-line-${key}" points="${months.map((m, i) => `${x(i)},${y(m[key])}`).join(' ')}"/>` +
    months.map((m, i) => `<circle class="running-dot running-dot-${key}" cx="${x(i)}" cy="${y(m[key])}" r="4"/>`).join('');

  box.innerHTML = `<svg width="${width}" height="${height}" role="img" aria-label="Monthly purchase and sale quantities; the table below has the same numbers">
      ${grid}${labels}<line class="running-cross" y1="${pad.top}" y2="${pad.top + plotH}" visibility="hidden"/>${series('in')}${series('out')}
    </svg><div class="running-tip" hidden></div>`;

  // Touch or move over the graph to read the nearest month.
  const svg = box.querySelector('svg');
  const cross = box.querySelector('.running-cross');
  const tip = box.querySelector('.running-tip');
  const show = (e) => {
    const px = e.clientX - svg.getBoundingClientRect().left;
    const i = months.length === 1 ? 0
      : Math.min(months.length - 1, Math.max(0, Math.round(((px - pad.left) / plotW) * (months.length - 1))));
    const m = months[i];
    cross.setAttribute('x1', x(i));
    cross.setAttribute('x2', x(i));
    cross.setAttribute('visibility', 'visible');
    tip.innerHTML = `<b>${m.label}</b><span><i class="running-key running-key-in"></i>Purchase ${m.in.toLocaleString()}</span><span><i class="running-key running-key-out"></i>Sale ${m.out.toLocaleString()}</span>`;
    tip.hidden = false;
    const left = x(i) + 12 + tip.offsetWidth > width ? x(i) - 12 - tip.offsetWidth : x(i) + 12;
    tip.style.left = Math.max(0, left) + 'px';
  };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', () => {
    tip.hidden = true;
    cross.setAttribute('visibility', 'hidden');
  });
}

// ================= WIFI NUMBERS MODAL =================

function initWifiModal() {
  const overlay = document.getElementById('wifiModal');
  document.getElementById('wifiCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));

  const search = document.getElementById('wifiSearch');
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => searchWifiNumbers(search.value.trim()), 300);
  });

  document.getElementById('wifiBtn').addEventListener('click', openWifiModal);
}

function openWifiModal() {
  document.getElementById('wifiSearch').value = '';
  document.getElementById('wifiTableBody').innerHTML = '';
  document.getElementById('wifiEmptyState').style.display = 'none';
  document.getElementById('wifiTotal').textContent = 'Type a code, number or name to search.';

  // Any user can search; adding wifi numbers is Admin only
  // (requireAdmin on POST /api/wifi-numbers).
  const isAdmin = (currentUser.role || '').trim().toLowerCase() === 'admin';
  document.getElementById('wifiAddBtn').style.display = isAdmin ? '' : 'none';

  document.getElementById('wifiModal').classList.add('open');
  document.getElementById('wifiSearch').focus();
}

async function searchWifiNumbers(keyword) {
  const tbody = document.getElementById('wifiTableBody');
  const empty = document.getElementById('wifiEmptyState');
  const total = document.getElementById('wifiTotal');

  if (!keyword) {
    tbody.innerHTML = '';
    empty.style.display = 'none';
    total.textContent = 'Type a code, number or name to search.';
    return;
  }

  try {
    const rows = await API.get('/wifi-numbers/search?q=' + encodeURIComponent(keyword));
    tbody.innerHTML = '';

    if (rows.length === 0) {
      empty.style.display = 'block';
      total.textContent = '';
      return;
    }
    empty.style.display = 'none';

    rows.forEach((r) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${escapeHtml(r.code || '—')}</td><td>${escapeHtml(r.number || '—')}</td><td>${escapeHtml(r.name || '—')}</td>`;
      tbody.appendChild(tr);
    });
    total.textContent = `${rows.length} Result(s)`;
  } catch (err) {
    total.textContent = 'Search error: ' + err.message;
  }
}

// ================= ADD WIFI NUMBER MODAL =================

function initWifiFormModal() {
  const overlay = document.getElementById('wifiFormModal');
  const form = document.getElementById('wifiForm');
  document.getElementById('wifiFormCancelBtn').addEventListener('click', () => overlay.classList.remove('open'));
  document.getElementById('wifiAddBtn').addEventListener('click', openWifiFormModal);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorText = document.getElementById('wifiFormError');
    errorText.textContent = '';

    const payload = {
      code: document.getElementById('wifiCode').value.trim(),
      number: document.getElementById('wifiNumber').value.trim(),
      name: document.getElementById('wifiName').value.trim()
    };

    try {
      await API.post('/wifi-numbers', payload);
      overlay.classList.remove('open');
      document.getElementById('wifiSearch').value = payload.name;
      await searchWifiNumbers(payload.name);
      setStatus('Wifi number added successfully.');
    } catch (err) {
      errorText.textContent = err.message;
    }
  });
}

function openWifiFormModal() {
  document.getElementById('wifiForm').reset();
  document.getElementById('wifiFormError').textContent = '';
  document.getElementById('wifiFormModal').classList.add('open');
}

// ================= TOOLS MODAL =================
// Everyone can add a new tool (name, count, photo). After that only Admin
// changes or deletes tools directly; anyone else's change (count, name,
// photo) or delete needs a reason and is sent to Admin as a request - the
// tool shows a small "requested" tag and stays as it was until Admin
// approves or rejects it. A new photo is shrunk here, then uploaded to
// public/images in the GitHub repo (like product photos) and the tool
// keeps its path.
// Photos = pieces: the count goes UP only by taking a photo. Anyone taps
// 📷 Add (+1) on the tool's frame (or + / Add Photo in its window); the
// photo is saved at once, no reason needed, and the count goes up by 1.
// A new photo never replaces an old one. Each frame shows the tool's
// name, count and all its photos. Deleting a photo, or lowering the
// count, follows the request rules above.

let allTools = [];
let toolsFilter = '';      // '' | 'Requested'
let editingToolId = null;  // null = adding
let toolPhotoChange;       // undefined = keep, null = remove, Blob = new photo (not uploaded yet), string = uploaded path
let toolPhotoPreviewUrl = null;

function toolRequestLabel(t) {
  if (t.pending_action === 'change') return '⏳ Change requested';
  if (t.pending_action === 'delete') return '⏳ Delete requested';
  if (toolPhotoRequests(t).length) return '⏳ Photo delete requested';
  return '';
}

// Extra photos someone asked to delete (waiting for Admin).
function toolPhotoRequests(t) {
  return (t.photos || []).filter((p) => p.delete_requested_by);
}

function toolHasRequest(t) {
  return !!t.pending_action || toolPhotoRequests(t).length > 0;
}

// Main photo first, then the extra ones: [{ src, by, photo }].
function toolAllPhotos(t) {
  const list = t.image_path ? [{ src: t.image_path, by: '', photo: null }] : [];
  (t.photos || []).forEach((p) => list.push({ src: p.image_path, by: p.added_by || '', photo: p }));
  return list;
}

// "count 5 → 3 · name A → B · new photo" for a change request.
function toolRequestSummary(t) {
  const parts = [];
  if (t.pending_quantity !== null && t.pending_quantity !== undefined) parts.push(`count ${t.quantity} → <b>${t.pending_quantity}</b>`);
  if (t.pending_name) parts.push(`name ${escapeHtml(t.name)} → <b>${escapeHtml(t.pending_name)}</b>`);
  if (t.pending_image_path === '') parts.push('remove photo');
  else if (t.pending_image_path) parts.push('new photo');
  return parts.join(' · ');
}

function initToolsModal() {
  const overlay = document.getElementById('toolsModal');
  document.getElementById('toolsBtn').addEventListener('click', openToolsModal);
  document.getElementById('toolsCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));
  document.getElementById('toolsSearch').addEventListener('input', renderToolsGrid);

  document.querySelectorAll('[data-tools-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      toolsFilter = chip.dataset.toolsFilter;
      document.querySelectorAll('[data-tools-filter]').forEach((c) => c.classList.toggle('active', c === chip));
      renderToolsGrid();
    });
  });

  // 📷 on a card opens the camera (or the file picker on a PC).
  const cameraInput = document.getElementById('toolCardCameraInput');
  let cameraToolId = null;
  cameraInput.addEventListener('change', async () => {
    const file = cameraInput.files && cameraInput.files[0];
    cameraInput.value = '';
    const tool = allTools.find((t) => t.id === cameraToolId);
    if (!file || !tool) return;
    setStatus(`Saving photo for ${tool.name}...`);
    try {
      const updated = await addToolPhoto(tool, file);
      setStatus(`Photo added to ${tool.name}: count ${updated.quantity}.`);
    } catch (err) {
      setStatus('');
      alert(err.message);
    }
  });

  // One listener for every frame:
  // - a photo: see it big (with the tool's other photos)
  // - 📷 Add (+1): take a photo; it is saved and the count goes up by 1
  // - −: Admin lowers the count at once; others get the form to send it
  //   as a request with a reason
  // - anywhere else: open the tool's window
  document.getElementById('toolsGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.tool-card[data-id]');
    if (!card) return;
    const tool = allTools.find((t) => t.id === Number(card.dataset.id));
    if (!tool) return;
    const thumb = e.target.closest('[data-view]');
    if (thumb) {
      openToolPhotoViewer(tool, Number(thumb.dataset.view));
      return;
    }
    if (e.target.closest('[data-add-photo]')) {
      cameraToolId = tool.id;
      cameraInput.click();
      return;
    }
    const stepBtn = e.target.closest('[data-change]');
    const change = stepBtn ? Number(stepBtn.dataset.change) : 0;
    if (change < 0 && isAdminUser()) changeToolCount(tool, change);
    else openToolFormModal(tool, Math.min(change, 0));
  });
}

function openToolsModal() {
  document.getElementById('toolsSearch').value = '';
  document.getElementById('toolsModal').classList.add('open');
  loadTools();
}

async function loadTools() {
  const total = document.getElementById('toolsTotal');
  total.textContent = 'Loading...';
  try {
    allTools = await API.get('/tools');
    renderToolsGrid();
  } catch (err) {
    total.textContent = 'Error loading tools: ' + err.message;
  }
}

function toolCardHtml(t) {
  const photos = toolAllPhotos(t);
  const photo = photos.length
    ? `<img src="${escapeHtml(photos[0].src)}" alt="${escapeHtml(t.name)}" loading="lazy">`
    : '<span class="tool-card-noimg">🛠️</span>';
  const photoReqs = toolPhotoRequests(t);
  const reqTitle = t.pending_action
    ? `Requested by ${t.requested_by || 'unknown'}${t.request_reason ? ' · Reason: ' + t.request_reason : ''}`
    : photoReqs.map((p) => `Photo delete requested by ${p.delete_requested_by} · Reason: ${p.delete_reason || '-'}`).join('\n');
  const reqKind = t.pending_action || 'delete';
  const reqTag = toolHasRequest(t)
    ? `<span class="tool-req-tag sim-req-tag sim-req-${reqKind}" title="${escapeHtml(reqTitle)}">${toolRequestLabel(t)}</span>`
    : '';
  // Every photo of the tool in its frame; tap one to see it big.
  const thumbs = photos.length
    ? photos.map((p, i) => `<img src="${escapeHtml(p.src)}" alt="${escapeHtml(t.name)} ${i + 1}" loading="lazy" data-view="${i}"${p.photo && p.photo.delete_requested_by ? ' class="tool-frame-requested"' : ''}>`).join('')
    : '<span class="tool-frame-nophoto">🛠️ No photo yet - tap 📷 to add one</span>';
  return `<div class="tool-card tool-frame${t.quantity === 0 ? ' tool-card-empty' : ''}" data-id="${t.id}">
    <div class="tool-frame-head">
      <div class="tool-card-name" title="${escapeHtml(t.name)}">${escapeHtml(t.name)}</div>
      <div class="tool-frame-count" title="Count">Count <span class="tool-card-count">${t.quantity}</span></div>
    </div>
    ${reqTag ? `<div class="tool-frame-req">${reqTag}</div>` : ''}
    <div class="tool-frame-photos">${thumbs}</div>
    <div class="tool-frame-foot">
      <span class="tool-frame-meta">${photos.length} photo(s)</span>
      <button type="button" class="tool-qty-btn" data-change="-1" aria-label="One less" title="One less"${t.quantity === 0 ? ' disabled' : ''}>−</button>
      <button type="button" class="btn btn-blue btn-sm tool-frame-add" data-add-photo title="Take a photo to add one more">📷 Add (+1)</button>
    </div>
  </div>`;
}

function renderToolsGrid() {
  const grid = document.getElementById('toolsGrid');
  const empty = document.getElementById('toolsEmptyState');
  const total = document.getElementById('toolsTotal');
  const keyword = document.getElementById('toolsSearch').value.trim().toLowerCase();

  document.getElementById('toolsCountAll').textContent = allTools.length;
  document.getElementById('toolsCountRequested').textContent = allTools.filter(toolHasRequest).length;

  const rows = allTools.filter((t) =>
    (!toolsFilter || toolHasRequest(t)) &&
    (!keyword || t.name.toLowerCase().includes(keyword))
  );
  grid.innerHTML = rows.map(toolCardHtml).join('');

  if (rows.length === 0) {
    empty.textContent = allTools.length === 0
      ? 'No tools yet. Tap "➕ Add Tool" to add one.'
      : (toolsFilter ? 'No requests waiting.' : 'No matching tools found.');
    empty.style.display = 'block';
  } else {
    empty.style.display = 'none';
  }
  const pieces = allTools.reduce((sum, t) => sum + t.quantity, 0);
  total.textContent = `Showing ${rows.length} of ${allTools.length} tool(s) · ${pieces} piece(s) in total · Tap a tool to open it`;
}

// Admin's +/- on a card: show the new count straight away, then save it.
// The server changes the count in one step, so quick taps add up.
async function changeToolCount(tool, change) {
  if (change < 0 && tool.quantity <= 0) return;
  const before = tool.quantity;
  tool.quantity = Math.max(0, before + change);
  renderToolsGrid();
  try {
    const result = await API.patch(`/tools/${tool.id}/count`, { change });
    tool.quantity = result.quantity;
    renderToolsGrid();
    setStatus(`${tool.name}: count ${result.quantity}.`);
  } catch (err) {
    tool.quantity = before;
    renderToolsGrid();
    alert('Could not update the count: ' + err.message);
  }
}

// ================= ADD / EDIT TOOL MODAL =================

// Uploads a shrunk tool photo to public/images in the GitHub repo and
// returns its path, e.g. images/tool-drill-machine-m1x2y3.jpg.
async function uploadToolPhoto(blob, toolName) {
  const form = new FormData();
  form.append('kind', 'tool');
  form.append('tool_name', toolName);
  form.append('image', blob, 'photo.jpg');
  try {
    const result = await API.post('/images/upload', form, true);
    return result.image_path;
  } catch (err) {
    throw new Error('Photo upload failed: ' + err.message);
  }
}

// ---- More photos of one tool ----

// Shrinks, uploads and saves one more photo of a tool, straight away (no
// reason, no approval), then refreshes the tool everywhere it is shown.
async function addToolPhoto(tool, file) {
  const blob = await compressImage(file, 800, 0.75);
  const imagePath = await uploadToolPhoto(blob, tool.name);
  const updated = await API.post(`/tools/${tool.id}/photos`, { image_path: imagePath });
  replaceTool(updated);
  return updated;
}

// Puts a tool as the server returned it into allTools and redraws. If its
// window is open, the count box moves up with it (keeping any − already
// pressed there).
function replaceTool(updated) {
  if (!updated || !updated.id) return;
  const i = allTools.findIndex((t) => t.id === updated.id);
  const before = i >= 0 ? allTools[i] : null;
  if (i >= 0) allTools[i] = updated;
  renderToolsGrid();
  if (editingToolId === updated.id) {
    const qty = document.getElementById('toolQuantity');
    const pressed = before ? (parseInt(qty.value, 10) || 0) - before.quantity : 0;
    qty.value = Math.max(0, updated.quantity + pressed);
    renderToolPhotosStrip();
  }
}

// The "Photos" row in the tool window: the main photo first, then the rest.
// 🗑: Admin deletes at once; others send a delete request with a reason.
// A photo with a request shows ⏳; Admin gets ✅ / ✖ on an extra photo
// (the main photo's request is approved in the box at the top).
function renderToolPhotosStrip() {
  const strip = document.getElementById('toolPhotosStrip');
  const tool = allTools.find((t) => t.id === editingToolId);
  const photos = tool ? toolAllPhotos(tool) : [];
  const admin = isAdminUser();
  document.getElementById('toolPhotosCount').textContent = photos.length ? `(${photos.length})` : '';
  if (!photos.length) {
    strip.innerHTML = '<span class="tool-photos-empty">No photos yet. Tap 📷 Add Photo.</span>';
    return;
  }
  const mainRequested = tool.pending_action === 'change' && tool.pending_image_path === '';
  strip.innerHTML = photos.map((item, index) => {
    const p = item.photo; // null = the main photo
    const req = p ? p.delete_requested_by : (mainRequested ? tool.requested_by || 'unknown' : null);
    const reason = p ? p.delete_reason : tool.request_reason;
    const reqTitle = req ? `Delete requested by ${req} · Reason: ${reason || '-'}` : '';
    let actions = '';
    if (req && admin && p) {
      actions = `<button type="button" class="tool-thumb-btn tool-thumb-ok" data-photo-decision="approve" title="Approve delete">✅</button>` +
                `<button type="button" class="tool-thumb-btn" data-photo-decision="reject" title="Reject delete">✖</button>`;
    } else if (!req && (p || !tool.pending_action)) {
      actions = `<button type="button" class="tool-thumb-btn" data-photo-delete title="${admin ? 'Delete photo' : 'Request delete'}">🗑</button>`;
    }
    const by = p ? `Added by ${item.by || 'unknown'}` : 'Main photo';
    return `<div class="tool-thumb${req ? ' tool-thumb-requested' : ''}" data-index="${index}" title="${escapeHtml(reqTitle || by)}">
      <img src="${escapeHtml(item.src)}" alt="" loading="lazy">
      ${req ? '<span class="tool-thumb-req">⏳</span>' : ''}
      <div class="tool-thumb-actions">${actions}</div>
    </div>`;
  }).join('');
}

function initToolPhotos() {
  const errorText = document.getElementById('toolFormError');
  const takeInput = document.getElementById('toolAddPhotoTakeInput');
  const chooseInput = document.getElementById('toolAddPhotoChooseInput');
  document.getElementById('toolAddPhotoTakeBtn').addEventListener('click', () => takeInput.click());
  document.getElementById('toolAddPhotoChooseBtn').addEventListener('click', () => chooseInput.click());

  // Each picked photo is saved at once, one after another.
  const onPicked = async (input) => {
    const files = Array.from(input.files || []);
    input.value = '';
    const tool = allTools.find((t) => t.id === editingToolId);
    if (!files.length || !tool) return;
    const buttons = ['toolAddPhotoTakeBtn', 'toolAddPhotoChooseBtn'].map((id) => document.getElementById(id));
    buttons.forEach((b) => { b.disabled = true; });
    try {
      for (let i = 0; i < files.length; i++) {
        errorText.textContent = `Saving photo ${i + 1} of ${files.length}...`;
        await addToolPhoto(allTools.find((t) => t.id === tool.id) || tool, files[i]);
      }
      errorText.textContent = '';
      setStatus(`${files.length} photo(s) added to ${tool.name}.`);
    } catch (err) {
      errorText.textContent = err.message;
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
    }
  };
  takeInput.addEventListener('change', () => onPicked(takeInput));
  chooseInput.addEventListener('change', () => onPicked(chooseInput));

  document.getElementById('toolPhotosStrip').addEventListener('click', async (e) => {
    const thumb = e.target.closest('.tool-thumb[data-index]');
    const tool = allTools.find((t) => t.id === editingToolId);
    if (!thumb || !tool) return;
    const index = Number(thumb.dataset.index);
    const item = toolAllPhotos(tool)[index];
    if (!item) return;
    const photo = item.photo; // null = the main photo
    errorText.textContent = '';

    try {
      if (e.target.closest('[data-photo-delete]')) {
        const admin = isAdminUser();
        let reason = '';
        if (admin) {
          if (!confirm(`Delete this photo of "${tool.name}"? This cannot be undone.`)) return;
        } else {
          reason = (prompt(`Why should this photo of "${tool.name}" be deleted? (one line)`) || '').replace(/\s+/g, ' ').trim();
          if (!reason) return;
        }
        if (!photo) {
          // Main photo: a tool change that removes it (a request for non-Admin).
          await API.put('/tools/' + tool.id, { name: tool.name, quantity: tool.quantity, image_path: null, reason });
          await loadTools();
          renderToolPhotosStrip();
          setStatus(admin ? `Photo of ${tool.name} deleted.` : `Photo delete request for ${tool.name} sent to Admin.`);
          return;
        }
        const result = await API.post(`/tools/${tool.id}/photos/${photo.id}/delete`, { reason });
        replaceTool(result);
        setStatus(result.deleted ? `Photo of ${tool.name} deleted.` : `Photo delete request for ${tool.name} sent to Admin.`);
        return;
      }
      const decisionBtn = e.target.closest('[data-photo-decision]');
      if (decisionBtn) {
        const decision = decisionBtn.dataset.photoDecision;
        if (decision === 'approve' && !confirm(`Approve deleting this photo of "${tool.name}"? This cannot be undone.`)) return;
        replaceTool(await API.post(`/tools/${tool.id}/photos/${photo.id}/${decision}`, {}));
        setStatus(`Photo delete request for ${tool.name} ${decision === 'approve' ? 'approved' : 'rejected'}.`);
        return;
      }
    } catch (err) {
      errorText.textContent = err.message;
      return;
    }

    // Tapped the photo itself: show it big, with the tool's other photos.
    openToolPhotoViewer(tool, index);
  });

  // Viewer: ‹ › to move, ✖ / Esc / tap outside to close.
  const viewer = document.getElementById('toolPhotoViewer');
  document.getElementById('toolViewerClose').addEventListener('click', closeToolPhotoViewer);
  document.getElementById('toolViewerPrev').addEventListener('click', () => stepToolPhotoViewer(-1));
  document.getElementById('toolViewerNext').addEventListener('click', () => stepToolPhotoViewer(1));
  viewer.addEventListener('click', (e) => { if (e.target === viewer) closeToolPhotoViewer(); });
  document.addEventListener('keydown', (e) => {
    if (!viewer.classList.contains('open')) return;
    if (e.key === 'Escape') closeToolPhotoViewer();
    else if (e.key === 'ArrowLeft') stepToolPhotoViewer(-1);
    else if (e.key === 'ArrowRight') stepToolPhotoViewer(1);
  });
}

let viewerPhotos = [];
let viewerIndex = 0;
let viewerToolName = '';

function openToolPhotoViewer(tool, index) {
  viewerPhotos = toolAllPhotos(tool);
  if (!viewerPhotos.length) return;
  viewerToolName = tool.name;
  viewerIndex = index;
  showToolPhotoViewer();
  document.getElementById('toolPhotoViewer').classList.add('open');
}

function showToolPhotoViewer() {
  const item = viewerPhotos[viewerIndex];
  document.getElementById('toolViewerImg').src = item.src;
  document.getElementById('toolViewerCaption').textContent =
    `${viewerToolName} · ${viewerIndex + 1} / ${viewerPhotos.length}` +
    (item.photo ? ` · added by ${item.by || 'unknown'}` : ' · main photo');
  const many = viewerPhotos.length > 1;
  document.getElementById('toolViewerPrev').style.display = many ? '' : 'none';
  document.getElementById('toolViewerNext').style.display = many ? '' : 'none';
}

function stepToolPhotoViewer(step) {
  viewerIndex = (viewerIndex + step + viewerPhotos.length) % viewerPhotos.length;
  showToolPhotoViewer();
}

function closeToolPhotoViewer() {
  document.getElementById('toolPhotoViewer').classList.remove('open');
}

function showToolPhoto(src) {
  if (toolPhotoPreviewUrl && src !== toolPhotoPreviewUrl) {
    URL.revokeObjectURL(toolPhotoPreviewUrl);
    toolPhotoPreviewUrl = null;
  }
  const img = document.getElementById('toolPhotoPreview');
  const emptyBox = document.getElementById('toolPhotoEmpty');
  if (src) {
    img.src = src;
    img.style.display = '';
    emptyBox.style.display = 'none';
  } else {
    img.removeAttribute('src');
    img.style.display = 'none';
    emptyBox.style.display = '';
  }
  document.getElementById('toolRemovePhotoBtn').style.display = src ? '' : 'none';
}

function initToolFormModal() {
  const overlay = document.getElementById('toolFormModal');
  const form = document.getElementById('toolForm');
  const qty = document.getElementById('toolQuantity');
  const reasonInput = document.getElementById('toolReason');
  const errorText = document.getElementById('toolFormError');

  document.getElementById('toolFormCancelBtn').addEventListener('click', () => overlay.classList.remove('open'));
  document.getElementById('toolsAddBtn').addEventListener('click', () => openToolFormModal(null));

  const stepQty = (change) => {
    const current = parseInt(qty.value, 10) || 0;
    qty.value = Math.max(0, current + change);
  };
  document.getElementById('toolQtyMinus').addEventListener('click', () => stepQty(-1));
  // + never just raises the number: it takes a photo, which saves it and
  // adds 1 (or undoes a − pressed here first).
  document.getElementById('toolQtyPlus').addEventListener('click', () => {
    const tool = allTools.find((t) => t.id === editingToolId);
    if (tool && (parseInt(qty.value, 10) || 0) < tool.quantity) stepQty(1);
    else document.getElementById('toolAddPhotoTakeInput').click();
  });

  // Photo: take one with the camera or choose one, shrink it, preview it.
  // It is only uploaded on Save, so Cancel leaves no stray file in GitHub.
  const takeInput = document.getElementById('toolTakePhotoInput');
  const chooseInput = document.getElementById('toolChoosePhotoInput');
  document.getElementById('toolTakePhotoBtn').addEventListener('click', () => takeInput.click());
  document.getElementById('toolChoosePhotoBtn').addEventListener('click', () => chooseInput.click());
  document.getElementById('toolPhotoBox').addEventListener('click', () => {
    if (!document.getElementById('toolTakePhotoBtn').disabled) takeInput.click();
  });
  const onPhotoPicked = async (input) => {
    const file = input.files && input.files[0];
    input.value = ''; // lets the same photo be picked again
    if (!file) return;
    errorText.textContent = 'Preparing photo...';
    try {
      // ~800px JPEG (around 60-150 KB): clear enough to recognise the tool,
      // small enough to keep the repo light.
      toolPhotoChange = await compressImage(file, 800, 0.75);
      const previewUrl = URL.createObjectURL(toolPhotoChange);
      showToolPhoto(previewUrl);
      toolPhotoPreviewUrl = previewUrl;
      errorText.textContent = '';
    } catch (err) {
      errorText.textContent = err.message;
    }
  };
  takeInput.addEventListener('change', () => onPhotoPicked(takeInput));
  chooseInput.addEventListener('change', () => onPhotoPicked(chooseInput));
  document.getElementById('toolRemovePhotoBtn').addEventListener('click', () => {
    toolPhotoChange = null;
    showToolPhoto(null);
  });

  const readReason = () => reasonInput.value.replace(/\s+/g, ' ').trim();
  const needReason = () => {
    errorText.textContent = 'Please enter a reason (one line).';
    reasonInput.focus();
  };

  // Save: add a tool (everyone), save changes (Admin) or send a change
  // request (others, with a reason).
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorText.textContent = '';
    const payload = {
      name: document.getElementById('toolName').value.trim(),
      quantity: parseInt(qty.value, 10)
    };
    if (!payload.name) {
      errorText.textContent = 'Please enter the tool name.';
      return;
    }
    if (!Number.isInteger(payload.quantity) || payload.quantity < 0) {
      errorText.textContent = 'Count must be a whole number, 0 or more.';
      return;
    }
    // New tool: count 1 with its photo, 0 without. Saved tool: the count
    // can't go up here - only by taking a photo.
    const current = allTools.find((t) => t.id === editingToolId);
    if (!editingToolId) payload.quantity = toolPhotoChange ? 1 : 0;
    else if (current && payload.quantity > current.quantity) {
      errorText.textContent = 'To add one more, tap 📷 Add Photo - each photo adds 1 to the count.';
      return;
    }
    const isRequest = editingToolId && !isAdminUser();
    if (editingToolId) {
      payload.reason = readReason();
      if (isRequest && !payload.reason) return needReason();
    }
    if (isRequest) {
      const tool = allTools.find((t) => t.id === editingToolId);
      const samePhoto = toolPhotoChange === undefined;
      if (tool && tool.name === payload.name && tool.quantity === payload.quantity && samePhoto) {
        errorText.textContent = 'Nothing was changed.';
        return;
      }
    }

    const saveBtn = document.getElementById('toolSaveBtn');
    saveBtn.disabled = true;
    try {
      if (toolPhotoChange instanceof Blob) {
        errorText.textContent = 'Uploading photo...';
        // Keep the uploaded path, so a retry after a failed Save
        // doesn't upload the same photo again.
        toolPhotoChange = await uploadToolPhoto(toolPhotoChange, payload.name);
        errorText.textContent = '';
      }
      if (toolPhotoChange !== undefined) payload.image_path = toolPhotoChange;

      if (editingToolId) await API.put('/tools/' + editingToolId, payload);
      else await API.post('/tools', payload);
      overlay.classList.remove('open');
      await loadTools();
      if (!editingToolId) setStatus(`Tool ${payload.name} added. Tap 📷 on it to add more photos.`);
      else if (isRequest) setStatus(`Change for tool ${payload.name} sent to Admin for approval.`);
      else setStatus(`Tool ${payload.name} updated.`);
    } catch (err) {
      errorText.textContent = err.message;
    } finally {
      saveBtn.disabled = false;
    }
  });

  // Delete: Admin deletes at once; others send a delete request (reason needed).
  document.getElementById('toolDeleteBtn').addEventListener('click', async () => {
    const tool = allTools.find((t) => t.id === editingToolId);
    if (!tool) return;
    errorText.textContent = '';
    const admin = isAdminUser();
    const reason = readReason();
    if (!admin && !reason) return needReason();
    if (admin && !confirm(`Delete tool "${tool.name}"? This cannot be undone.`)) return;
    try {
      const result = await API.post(`/tools/${tool.id}/delete`, { reason });
      overlay.classList.remove('open');
      await loadTools();
      setStatus(result.deleted
        ? `Tool ${tool.name} deleted.`
        : `Delete request for tool ${tool.name} sent to Admin.`);
    } catch (err) {
      errorText.textContent = err.message;
    }
  });

  // Admin: approve / reject a request from the tool's window.
  const decide = async (decision) => {
    const tool = allTools.find((t) => t.id === editingToolId);
    if (!tool || !tool.pending_action) return;
    const action = tool.pending_action;
    errorText.textContent = '';
    if (decision === 'approve' && action === 'delete' &&
        !confirm(`Approve deleting tool "${tool.name}"? This cannot be undone.`)) return;
    try {
      await API.post(`/tools/${tool.id}/${decision}`, {});
      overlay.classList.remove('open');
      await loadTools();
      const done = decision === 'approve' ? 'approved' : 'rejected';
      setStatus(`${action === 'delete' ? 'Delete' : 'Change'} request for tool ${tool.name} ${done}.`);
    } catch (err) {
      errorText.textContent = err.message;
    }
  };
  document.getElementById('toolApproveBtn').addEventListener('click', () => decide('approve'));
  document.getElementById('toolRejectBtn').addEventListener('click', () => decide('reject'));
}

// tool: null to add a new one. countChange: a − tap from a card
// (non-Admin), pre-filled into the count so it can be sent as a request.
function openToolFormModal(tool, countChange = 0) {
  const admin = isAdminUser();
  const pending = !!(tool && tool.pending_action);
  const locked = tool && !admin && pending; // waiting for Admin: nothing to send
  editingToolId = tool ? tool.id : null;
  toolPhotoChange = undefined;
  document.getElementById('toolForm').reset();
  document.getElementById('toolFormError').textContent = '';

  let title = '➕ ADD TOOL';
  if (tool) title = admin ? '✏️ EDIT TOOL' : (locked ? '🛠️ TOOL' : '✏️ REQUEST CHANGE');
  document.getElementById('toolFormTitle').textContent = title;

  document.getElementById('toolName').value = tool ? tool.name : '';
  document.getElementById('toolQuantity').value = tool ? Math.max(0, tool.quantity + countChange) : 1;
  showToolPhoto(tool ? tool.image_path : null);

  // New tool: name + first photo (count is set by the photo).
  // Saved tool: count with − / + (+ takes a photo) and all its photos;
  // a new photo never replaces an old one.
  document.getElementById('toolMainPhotoBlock').style.display = tool ? 'none' : '';
  document.getElementById('toolCountBlock').style.display = tool ? '' : 'none';
  document.getElementById('toolMorePhotos').style.display = tool ? '' : 'none';
  if (tool) renderToolPhotosStrip();

  // Non-admin on an existing tool: explain that changes need approval.
  const note = document.getElementById('toolFormNote');
  note.textContent = 'Changes and deletes are sent to Admin for approval. Please give a reason.';
  note.style.display = tool && !admin && !locked ? '' : 'none';

  // Open request: who asked, what and why. Admin can approve / reject.
  const requestBox = document.getElementById('toolRequestBox');
  if (pending) {
    const what = tool.pending_action === 'delete' ? 'Delete requested' : 'Change requested';
    const summary = tool.pending_action === 'change' ? `<br>${toolRequestSummary(tool)}` : '';
    const photo = tool.pending_image_path
      ? `<br><img class="tool-request-photo" src="${escapeHtml(tool.pending_image_path)}" alt="New photo">`
      : '';
    const reason = tool.request_reason ? `<br>Reason: ${escapeHtml(tool.request_reason)}` : '';
    document.getElementById('toolRequestText').innerHTML =
      `⏳ <b>${what}</b> by ${escapeHtml(tool.requested_by || 'unknown')}${summary}${reason}${photo}` +
      (admin ? '' : '<br><small>Waiting for Admin approval.</small>');
    document.getElementById('toolRequestActions').style.display = admin ? '' : 'none';
    requestBox.className = `sim-request-box sim-req-${tool.pending_action}`;
    requestBox.style.display = '';
  } else {
    requestBox.style.display = 'none';
  }

  // While a request waits, a non-admin can only look.
  // (+ and Add Photo stay on: a new photo is always allowed.)
  ['toolName', 'toolQuantity', 'toolQtyMinus', 'toolTakePhotoBtn', 'toolChoosePhotoBtn', 'toolRemovePhotoBtn']
    .forEach((id) => { document.getElementById(id).disabled = !!locked; });

  // Reason: required for non-admin changes/deletes, optional for Admin.
  document.getElementById('toolReasonBox').style.display = tool && !locked ? '' : 'none';
  document.getElementById('toolReasonRequired').style.display = admin ? 'none' : '';
  document.getElementById('toolReasonOptional').style.display = admin ? '' : 'none';

  const saveBtn = document.getElementById('toolSaveBtn');
  saveBtn.textContent = tool && !admin ? '📨 Send Request' : '💾 Save';
  saveBtn.style.display = locked ? 'none' : '';

  const deleteBtn = document.getElementById('toolDeleteBtn');
  deleteBtn.textContent = admin ? '🗑 Delete' : '🗑 Request Delete';
  deleteBtn.style.display = tool && !locked ? '' : 'none';

  document.getElementById('toolFormModal').classList.add('open');
  if (!tool) document.getElementById('toolName').focus();
  else if (countChange && !locked) document.getElementById('toolReason').focus();
}

// ================= SIM STOCK MODAL =================
// Everyone can see and edit SIMs. Admin adds and deletes directly; anyone
// else's add or delete is sent to Admin as a request, and the SIM shows a
// small "requested" tag until Admin approves or rejects it. Every delete
// needs a one-line reason (e.g. customer name).

let allSims = [];
let simFilter = '';      // '' | 'New' | 'Activated' | 'Requested'
let editingSimId = null; // null = adding

function isAdminUser() {
  return ((currentUser && currentUser.role) || '').trim().toLowerCase() === 'admin';
}

function simRequestLabel(sim) {
  if (sim.pending_action === 'add') return '⏳ Add requested';
  if (sim.pending_action === 'delete') return '⏳ Delete requested';
  return '';
}

function initSimModal() {
  const overlay = document.getElementById('simModal');
  document.getElementById('simCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));
  document.getElementById('simStockBtn').addEventListener('click', openSimModal);
  document.getElementById('simSearch').addEventListener('input', renderSimTable);

  document.querySelectorAll('[data-sim-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      simFilter = chip.dataset.simFilter;
      document.querySelectorAll('[data-sim-filter]').forEach((c) => c.classList.toggle('active', c === chip));
      renderSimTable();
    });
  });

  // Tap a row (or card on mobile) to edit that SIM.
  document.getElementById('simTableBody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const sim = allSims.find((s) => s.id === Number(tr.dataset.id));
    if (sim) openSimFormModal(sim);
  });
}

function openSimModal() {
  document.getElementById('simSearch').value = '';
  document.getElementById('simModal').classList.add('open');
  loadSims();
}

async function loadSims() {
  const total = document.getElementById('simTotal');
  total.textContent = 'Loading...';
  try {
    allSims = await API.get('/sim-stock');
    renderSimTable();
  } catch (err) {
    total.textContent = 'Error loading SIM stock: ' + err.message;
  }
}

function renderSimTable() {
  const tbody = document.getElementById('simTableBody');
  const empty = document.getElementById('simEmptyState');
  const total = document.getElementById('simTotal');
  const keyword = document.getElementById('simSearch').value.trim().toLowerCase();

  const newCount = allSims.filter((s) => s.status === 'New').length;
  document.getElementById('simCountAll').textContent = allSims.length;
  document.getElementById('simCountNew').textContent = newCount;
  document.getElementById('simCountActivated').textContent = allSims.length - newCount;
  document.getElementById('simCountRequested').textContent = allSims.filter((s) => s.pending_action).length;

  const rows = allSims.filter((s) =>
    (!simFilter || (simFilter === 'Requested' ? !!s.pending_action : s.status === simFilter)) &&
    (!keyword || [s.sim_code, s.number, s.comment].some((v) => (v || '').toLowerCase().includes(keyword)))
  );

  tbody.innerHTML = rows.map((s) => {
    const cls = s.status === 'Activated' ? 'sim-badge-activated' : 'sim-badge-new';
    const reqTitle = s.pending_action
      ? `Requested by ${s.requested_by || 'unknown'}${s.request_reason ? ' · Reason: ' + s.request_reason : ''}`
      : '';
    const reqTag = s.pending_action
      ? ` <span class="sim-req-tag sim-req-${s.pending_action}" title="${escapeHtml(reqTitle)}">${simRequestLabel(s)}</span>`
      : '';
    return `<tr data-id="${s.id}"${s.pending_action ? ' class="sim-row-requested"' : ''}>
      <td class="sim-code" data-label="SIM Code">${escapeHtml(s.sim_code)}</td>
      <td class="sim-status" data-label="Status"><span class="sim-badge ${cls}">${s.status === 'Activated' ? '✅' : '🆕'} ${escapeHtml(s.status)}</span>${reqTag}</td>
      <td class="sim-number" data-label="Number">${escapeHtml(s.number || '—')}</td>
      <td class="sim-comment" data-label="Comment">${escapeHtml(s.comment || '—')}</td>
    </tr>`;
  }).join('');

  if (rows.length === 0) {
    empty.textContent = allSims.length === 0
      ? 'No SIMs yet. Tap "➕ Add SIM" to add one.'
      : 'No matching SIMs found.';
    empty.style.display = 'block';
  } else {
    empty.style.display = 'none';
  }
  total.textContent = `Showing ${rows.length} of ${allSims.length} SIM(s) · Tap a row to edit`;
}

// ================= ADD / EDIT SIM MODAL =================

function initSimFormModal() {
  const overlay = document.getElementById('simFormModal');
  const form = document.getElementById('simForm');
  document.getElementById('simFormCancelBtn').addEventListener('click', () => overlay.classList.remove('open'));
  document.getElementById('simAddBtn').addEventListener('click', () => openSimFormModal(null));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorText = document.getElementById('simFormError');
    errorText.textContent = '';

    const payload = {
      sim_code: document.getElementById('simCode').value.trim(),
      status: form.querySelector('input[name="simStatus"]:checked').value,
      number: document.getElementById('simNumber').value.trim(),
      comment: document.getElementById('simComment').value.trim()
    };

    try {
      if (editingSimId) {
        await API.put('/sim-stock/' + editingSimId, payload);
      } else {
        await API.post('/sim-stock', payload);
      }
      overlay.classList.remove('open');
      await loadSims();
      if (editingSimId) setStatus(`SIM ${payload.sim_code} updated.`);
      else if (isAdminUser()) setStatus(`SIM ${payload.sim_code} added.`);
      else setStatus(`SIM ${payload.sim_code} sent to Admin for approval.`);
    } catch (err) {
      errorText.textContent = err.message;
    }
  });

  // Delete takes two taps: the first shows the reason box, the second
  // sends it (Admin: deletes now; others: sends a delete request).
  const deleteBtn = document.getElementById('simDeleteBtn');
  const reasonBox = document.getElementById('simDeleteReasonBox');
  const reasonInput = document.getElementById('simDeleteReason');
  const errorText = document.getElementById('simFormError');

  deleteBtn.addEventListener('click', async () => {
    const sim = allSims.find((s) => s.id === editingSimId);
    if (!sim) return;
    errorText.textContent = '';

    if (reasonBox.style.display === 'none') {
      reasonBox.style.display = '';
      deleteBtn.textContent = isAdminUser() ? '🗑 Confirm Delete' : '📨 Send Delete Request';
      reasonInput.focus();
      return;
    }

    const reason = reasonInput.value.replace(/\s+/g, ' ').trim();
    if (!reason) {
      errorText.textContent = 'Please enter a reason (one line, e.g. customer name).';
      reasonInput.focus();
      return;
    }
    if (isAdminUser() && !confirm(`Delete SIM "${sim.sim_code}"? This cannot be undone.`)) return;

    try {
      const result = await API.post(`/sim-stock/${sim.id}/delete`, { reason });
      overlay.classList.remove('open');
      await loadSims();
      setStatus(result.deleted
        ? `SIM ${sim.sim_code} deleted.`
        : `Delete request for SIM ${sim.sim_code} sent to Admin.`);
    } catch (err) {
      errorText.textContent = err.message;
    }
  });

  // Enter in the one-line reason box sends the delete, not the Save form.
  reasonInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      deleteBtn.click();
    }
  });

  // Admin: approve / reject a request from the SIM's edit window.
  const decide = async (decision) => {
    const sim = allSims.find((s) => s.id === editingSimId);
    if (!sim || !sim.pending_action) return;
    const action = sim.pending_action;
    errorText.textContent = '';
    if (decision === 'approve' && action === 'delete' &&
        !confirm(`Approve deleting SIM "${sim.sim_code}"? This cannot be undone.`)) return;
    try {
      await API.post(`/sim-stock/${sim.id}/${decision}`, {});
      overlay.classList.remove('open');
      await loadSims();
      const done = decision === 'approve' ? 'approved' : 'rejected';
      setStatus(`${action === 'add' ? 'Add' : 'Delete'} request for SIM ${sim.sim_code} ${done}.`);
    } catch (err) {
      errorText.textContent = err.message;
    }
  };
  document.getElementById('simApproveBtn').addEventListener('click', () => decide('approve'));
  document.getElementById('simRejectBtn').addEventListener('click', () => decide('reject'));
}

function openSimFormModal(sim) {
  const isAdmin = isAdminUser();
  editingSimId = sim ? sim.id : null;
  document.getElementById('simForm').reset();
  document.getElementById('simFormError').textContent = '';
  document.getElementById('simFormTitle').textContent = sim ? '✏️ EDIT SIM' : (isAdmin ? '➕ ADD SIM' : '➕ REQUEST NEW SIM');

  document.getElementById('simCode').value = sim ? sim.sim_code : '';
  document.getElementById('simNumber').value = sim ? (sim.number || '') : '';
  document.getElementById('simComment').value = sim ? (sim.comment || '') : '';
  const status = sim ? sim.status : 'New';
  document.querySelector(`#simForm input[name="simStatus"][value="${status}"]`).checked = true;

  // Non-admin adding: say it needs approval.
  const note = document.getElementById('simFormNote');
  note.textContent = 'This SIM will be added after Admin approves it.';
  note.style.display = !sim && !isAdmin ? '' : 'none';
  document.querySelector('#simForm button[type="submit"]').textContent =
    !sim && !isAdmin ? '📨 Send Request' : '💾 Save';

  // Open request on this SIM: show who asked and why; Admin can decide.
  const requestBox = document.getElementById('simRequestBox');
  if (sim && sim.pending_action) {
    const what = sim.pending_action === 'add' ? 'Add requested' : 'Delete requested';
    const reason = sim.request_reason ? ` · Reason: ${escapeHtml(sim.request_reason)}` : '';
    document.getElementById('simRequestText').innerHTML =
      `⏳ <b>${what}</b> by ${escapeHtml(sim.requested_by || 'unknown')}${reason}` +
      (isAdmin ? '' : '<br><small>Waiting for Admin approval.</small>');
    document.getElementById('simRequestActions').style.display = isAdmin ? '' : 'none';
    requestBox.className = `sim-request-box sim-req-${sim.pending_action}`;
    requestBox.style.display = '';
  } else {
    requestBox.style.display = 'none';
  }

  // Delete: Admin always; others only when no request is already open.
  const deleteBtn = document.getElementById('simDeleteBtn');
  deleteBtn.textContent = isAdmin ? '🗑 Delete' : '🗑 Request Delete';
  deleteBtn.style.display = sim && (isAdmin || !sim.pending_action) ? '' : 'none';
  document.getElementById('simDeleteReasonBox').style.display = 'none';
  document.getElementById('simDeleteReason').value = '';

  document.getElementById('simFormModal').classList.add('open');
  if (!sim) document.getElementById('simCode').focus();
}

// ================= INVOICE MODAL =================

let invoiceItems = [];
let invoiceRowCounter = 0;
// invoiceSaved: the invoice exists in the DB (it stays editable - changes
//   are sent with "Update Invoice", or automatically before Print/Download).
// invoiceDirty: something changed since the last save.
// invoiceOutputMode: briefly true while printing / capturing the JPEG, so
//   the sheet renders as clean locked text exactly like before.
let invoiceSaved = false;
let invoiceDirty = false;
let invoiceOutputMode = false;
let currentInvoiceId = null;

const INVOICE_FORM_FIELD_IDS = [
  'invCustomerName', 'invCustomerMobile', 'invCustomerAddress',
  'invProjectLocation', 'invInstallType', 'invPaymentMode', 'invDate',
  'invDiscount', 'invAdvance'
];

// These two lines always sit at the bottom of every new invoice. The user
// fills in the quantity / unit price by hand; the names are fixed and can't
// be edited or removed.
const FIXED_INVOICE_ITEM_NAMES = ['Hardware Materials', 'Installation/Repairing Charges'];

function formatRs(n) {
  return 'Rs ' + Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

// Warranty is picked from a short list. 0 means no warranty ("N/W").
const WARRANTY_OPTIONS = [0, 1, 2, 3];
function warrantyText(years) {
  const n = Number(years) || 0;
  if (n <= 0) return 'N/W';
  return n + (n === 1 ? ' Year' : ' Years');
}

function initInvoiceModal() {
  document.getElementById('invoiceBtn').addEventListener('click', openInvoiceModal);
  document.getElementById('invoiceCloseBtn').addEventListener('click', () => {
    if (invoiceDirty && !confirm('You have changes that are not saved. Close anyway?')) return;
    document.getElementById('invoiceModal').classList.remove('open');
  });

  ['invCustomerName', 'invCustomerMobile', 'invCustomerAddress', 'invDate'].forEach((id) => {
    document.getElementById(id).addEventListener('input', checkInvoiceUnlock);
  });

  document.getElementById('invDiscount').addEventListener('input', recalcInvoiceTotals);
  document.querySelectorAll('input[name="invCustomerType"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      // Switching to New Customer clears the automatic 10% so it can be typed manually.
      if (radio.value === 'new') document.getElementById('invDiscount').value = 0;
      applyCustomerTypeDiscount();
      recalcInvoiceTotals();
    });
  });
  document.getElementById('invAdvance').addEventListener('input', recalcInvoiceTotals);

  const search = document.getElementById('invStockSearch');
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => searchInvoiceStock(search.value.trim()), 250);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.invoice-search-wrap')) {
      document.getElementById('invStockResults').innerHTML = '';
    }
  });

  document.getElementById('invAddBlankBtn').addEventListener('click', () => addInvoiceItem(null));

  document.getElementById('invClearBtn').addEventListener('click', () => {
    if (invoiceItems.length > 0 && !confirm('Clear this invoice? Everything entered will be lost.')) return;
    resetInvoiceForm();
  });

  document.getElementById('invSaveBtn').addEventListener('click', saveInvoice);
  document.getElementById('invPrintBtn').addEventListener('click', printInvoice);
  document.getElementById('invDownloadBtn').addEventListener('click', downloadInvoiceImage);
  document.getElementById('invNewBtn').addEventListener('click', () => {
    if (invoiceDirty && !confirm('You have changes that are not saved. Start a new invoice anyway?')) return;
    resetInvoiceForm();
  });

  // Any edit to a saved invoice marks it as changed, so "Update Invoice"
  // lights up and Print/Download save the new values first.
  // (Listening on the whole modal also catches the Regular/New customer radios.)
  const modal = document.getElementById('invoiceModal');
  const onFieldEdit = (e) => {
    if (e.target.id === 'invStockSearch') return;
    markInvoiceDirty();
  };
  modal.addEventListener('input', onFieldEdit);
  modal.addEventListener('change', onFieldEdit);

  document.getElementById('invoiceItemsBody').addEventListener('input', (e) => {
    const tr = e.target.closest('tr');
    if (!tr) return;
    const rowId = Number(tr.dataset.rowId);
    const item = invoiceItems.find((it) => it.rowId === rowId);
    if (!item) return;

    const field = e.target.dataset.field;
    if (field === 'item_name') {
      item.item_name = e.target.value;
    } else if (field === 'warranty_years') {
      item.warranty_years = e.target.value;
    } else if (field === 'quantity') {
      item.quantity = e.target.value;
    } else if (field === 'unit_price') {
      item.unit_price = e.target.value;
    }

    if (field === 'quantity' || field === 'unit_price') {
      tr.querySelector('.invoice-row-total').textContent = formatRs(
        (Number(item.quantity) || 0) * (Number(item.unit_price) || 0)
      );
      recalcInvoiceTotals();
    }
  });

  document.getElementById('invoiceItemsBody').addEventListener('click', (e) => {
    const btn = e.target.closest('.invoice-row-remove');
    if (!btn) return;
    removeInvoiceItem(Number(btn.closest('tr').dataset.rowId));
  });
}

function openInvoiceModal() {
  resetInvoiceForm();
  document.getElementById('invoiceModal').classList.add('open');
}

function markInvoiceDirty() {
  if (!invoiceSaved || invoiceOutputMode || invoiceDirty) return;
  invoiceDirty = true;
  checkInvoiceUnlock();
}

// The Director's signature and stamp image appears on every invoice,
// whoever made it.
function setInvoiceSignature() {
  document.getElementById('invSign').classList.add('signed');
}

function resetInvoiceForm() {
  setInvoiceSignature(((currentUser && currentUser.role) || '').trim().toLowerCase() === 'admin');
  invoiceSaved = false;
  invoiceDirty = false;
  invoiceOutputMode = false;
  invoiceItems = [];
  invoiceRowCounter = 0;
  currentInvoiceId = null;

  document.getElementById('invCustomerName').value = '';
  document.getElementById('invCustomerMobile').value = '';
  document.getElementById('invCustomerAddress').value = '';
  document.getElementById('invProjectLocation').value = '';
  document.getElementById('invInstallType').value = '';
  document.getElementById('invPaymentMode').value = 'Ready Cash';
  document.getElementById('invDate').value = new Date().toISOString().slice(0, 10);
  document.getElementById('invDiscount').value = 0;
  document.getElementById('invAdvance').value = 0;
  document.querySelector('input[name="invCustomerType"][value="new"]').checked = true;
  document.querySelectorAll('input[name="invCustomerType"]').forEach((r) => { r.disabled = false; });
  document.getElementById('invStockSearch').value = '';
  document.getElementById('invStockResults').innerHTML = '';
  document.getElementById('invoiceFormError').textContent = '';
  document.getElementById('invNoValue').textContent = 'DRAFT';
  document.getElementById('invMakerValue').textContent = (currentUser && currentUser.username) || '—';

  INVOICE_FORM_FIELD_IDS.forEach((id) => { document.getElementById(id).disabled = false; });

  document.getElementById('invClearBtn').style.display = '';
  document.getElementById('invSaveBtn').style.display = '';
  document.getElementById('invSaveBtn').textContent = '💾 Save Invoice';
  document.getElementById('invPrintBtn').style.display = 'none';
  document.getElementById('invDownloadBtn').style.display = 'none';
  document.getElementById('invNewBtn').style.display = 'none';

  appendFixedInvoiceItems();

  applyCustomerTypeDiscount();
  renderInvoiceItems();
  recalcInvoiceTotals();
  checkInvoiceUnlock();
}

function appendFixedInvoiceItems() {
  FIXED_INVOICE_ITEM_NAMES.forEach((name) => {
    invoiceRowCounter += 1;
    invoiceItems.push({
      rowId: invoiceRowCounter,
      product_id: null,
      item_name: name,
      warranty_years: 0,
      quantity: 1,
      unit_price: 0,
      fixed: true
    });
  });
}

function checkInvoiceUnlock() {
  const unlocked =
    document.getElementById('invCustomerName').value.trim() &&
    document.getElementById('invCustomerMobile').value.trim() &&
    document.getElementById('invCustomerAddress').value.trim() &&
    document.getElementById('invDate').value;

  // Something is actually worth invoicing once at least one line has a price.
  const hasPricedLine = invoiceItems.some((it) => Number(it.unit_price) > 0);

  document.getElementById('invoiceLockNotice').style.display = unlocked ? 'none' : 'block';
  document.getElementById('invStockSearch').disabled = !unlocked;
  document.getElementById('invAddBlankBtn').disabled = !unlocked;
  // A saved invoice only needs "Update Invoice" once something has changed.
  document.getElementById('invSaveBtn').disabled =
    !unlocked || !hasPricedLine || (invoiceSaved && !invoiceDirty);
}

function renderInvoiceItems() {
  const tbody = document.getElementById('invoiceItemsBody');
  const empty = document.getElementById('invoiceItemsEmpty');

  if (invoiceItems.length === 0) {
    tbody.innerHTML = '';
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';

  tbody.innerHTML = invoiceItems.map((it, idx) => {
    const years = Number(it.warranty_years) || 0;
    const nameLock = it.fixed ? 'disabled' : '';
    const asText = invoiceOutputMode;
    const warrantyCell = asText
      ? `<span class="inv-war-text${years > 0 ? '' : ' is-nw'}">${warrantyText(years)}</span>`
      : `<select data-field="warranty_years">` +
          WARRANTY_OPTIONS.map((y) =>
            `<option value="${y}"${y === years ? ' selected' : ''}>${warrantyText(y)}</option>`
          ).join('') +
        `</select>`;
    // While printing / downloading, lines show plain text (wraps long names,
    // and renders cleanly in the JPEG - inputs get clipped by html2canvas on phones).
    const descCell = asText
      ? `<span class="inv-cell-text inv-desc-text">${escapeHtml(it.item_name)}</span>`
      : `<input type="text" data-field="item_name" value="${escapeHtml(it.item_name)}" placeholder="Item description" ${nameLock}>`;
    const qtyCell = asText
      ? `<span class="inv-cell-text">${escapeHtml(String(it.quantity))}</span>`
      : `<input type="number" min="1" data-field="quantity" value="${it.quantity}">`;
    const unitCell = asText
      ? `<span class="inv-cell-text">${formatRs(it.unit_price).replace('Rs ', '')}</span>`
      : `<input type="number" min="0" step="0.01" data-field="unit_price" value="${it.unit_price}">`;
    return `
    <tr data-row-id="${it.rowId}">
      <td class="c-no">${idx + 1}</td>
      <td class="c-desc">${descCell}</td>
      <td class="c-war">${warrantyCell}</td>
      <td class="c-qty">${qtyCell}</td>
      <td class="c-unit">${unitCell}</td>
      <td class="c-tot invoice-row-total">${formatRs((Number(it.quantity) || 0) * (Number(it.unit_price) || 0))}</td>
      <td class="c-rm no-print">${asText || it.fixed ? '' :'<button type="button" class="invoice-row-remove" title="Remove">✕</button>'}</td>
    </tr>
  `;
  }).join('');
}

const REGULAR_CUSTOMER_DISCOUNT_RATE = 0.10;

function isRegularCustomer() {
  const checked = document.querySelector('input[name="invCustomerType"]:checked');
  return !!checked && checked.value === 'regular';
}

// Regular Customer: discount box is locked to 10% of the subtotal.
// New Customer: discount box is free for manual entry.
function applyCustomerTypeDiscount() {
  document.getElementById('invDiscount').readOnly = isRegularCustomer();
}

function recalcInvoiceTotals() {
  const subtotal = invoiceItems.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0), 0);
  if (!invoiceOutputMode && isRegularCustomer()) {
    document.getElementById('invDiscount').value = Math.round(subtotal * REGULAR_CUSTOMER_DISCOUNT_RATE * 100) / 100;
  }
  const discount = Number(document.getElementById('invDiscount').value) || 0;
  const advance = Number(document.getElementById('invAdvance').value) || 0;
  const finalAmount = Math.max(subtotal - discount, 0);
  const balanceDue = finalAmount - advance;

  document.getElementById('invSubtotal').textContent = formatRs(subtotal);
  document.getElementById('invFinalAmount').textContent = formatRs(finalAmount);
  document.getElementById('invBalanceDue').textContent = formatRs(balanceDue);

  checkInvoiceUnlock();
}

function addInvoiceItem(product) {
  invoiceRowCounter += 1;
  const newItem = {
    rowId: invoiceRowCounter,
    product_id: product ? product.id : null,
    item_name: product ? product.product_name : '',
    warranty_years: 0,
    quantity: 1,
    unit_price: product ? Number(product.price) : 0
  };

  // Keep "Hardware Materials" / "Installation..." pinned to the bottom -
  // new items go in just above the first fixed line.
  const firstFixed = invoiceItems.findIndex((it) => it.fixed);
  if (firstFixed === -1) invoiceItems.push(newItem);
  else invoiceItems.splice(firstFixed, 0, newItem);

  document.getElementById('invStockSearch').value = '';
  document.getElementById('invStockResults').innerHTML = '';

  markInvoiceDirty();
  renderInvoiceItems();
  recalcInvoiceTotals();
}

function removeInvoiceItem(rowId) {
  const item = invoiceItems.find((it) => it.rowId === rowId);
  if (!item || item.fixed) return;
  invoiceItems = invoiceItems.filter((it) => it.rowId !== rowId);
  markInvoiceDirty();
  renderInvoiceItems();
  recalcInvoiceTotals();
}

async function searchInvoiceStock(keyword) {
  const results = document.getElementById('invStockResults');
  if (!keyword) {
    results.innerHTML = '';
    return;
  }

  try {
    const rows = await API.get('/products/search?q=' + encodeURIComponent(keyword));
    if (rows.length === 0) {
      results.innerHTML = '<div class="invoice-search-empty">No matching products.</div>';
      return;
    }
    results.innerHTML = rows.map((p, i) => `
      <div class="invoice-search-item" data-index="${i}">
        <span>${escapeHtml(p.product_name)}</span>
        <span class="invoice-search-meta">${formatRs(p.price)} · Stock ${p.stock_count}</span>
      </div>
    `).join('');

    results.querySelectorAll('.invoice-search-item').forEach((el, i) => {
      el.addEventListener('click', () => addInvoiceItem(rows[i]));
    });
  } catch (err) {
    results.innerHTML = `<div class="invoice-search-empty">${escapeHtml(err.message)}</div>`;
  }
}

function buildInvoicePayload() {
  return {
    customer_name: document.getElementById('invCustomerName').value.trim(),
    customer_mobile: document.getElementById('invCustomerMobile').value.trim(),
    customer_address: document.getElementById('invCustomerAddress').value.trim(),
    invoice_date: document.getElementById('invDate').value,
    items: invoiceItems.map((it) => ({
      product_id: it.product_id,
      item_name: (it.item_name || '').trim(),
      warranty: warrantyText(it.warranty_years),
      quantity: Number(it.quantity),
      unit_price: Number(it.unit_price)
    })),
    discount: Number(document.getElementById('invDiscount').value) || 0,
    advance_paid: Number(document.getElementById('invAdvance').value) || 0,
    created_by: currentUser.username
  };
}

// First save creates the invoice (POST); after that the same button reads
// "Update Invoice" and overwrites the saved record (PUT), keeping its number.
// Returns true when the invoice in the DB matches what's on screen.
async function saveInvoice() {
  const errorText = document.getElementById('invoiceFormError');
  errorText.textContent = '';
  const saveBtn = document.getElementById('invSaveBtn');
  const payload = buildInvoicePayload();

  saveBtn.disabled = true;
  try {
    const isUpdate = invoiceSaved;
    const invoice = isUpdate
      ? await API.put('/invoices/' + currentInvoiceId, payload)
      : await API.post('/invoices', payload);
    enterInvoiceSavedMode(invoice);
    setStatus(`Invoice #${invoice.id} ${isUpdate ? 'updated' : 'saved'} for ${invoice.customer_name}.`);
    return true;
  } catch (err) {
    errorText.textContent = err.message;
    checkInvoiceUnlock();
    return false;
  }
}

// Print / Download always use the latest values: unsaved edits are saved first.
async function ensureInvoiceSaved() {
  if (!invoiceSaved) return false;
  if (!invoiceDirty) return true;
  return saveInvoice();
}

function enterInvoiceSavedMode(invoice) {
  invoiceSaved = true;
  invoiceDirty = false;
  currentInvoiceId = invoice.id;

  document.getElementById('invNoValue').textContent = `INV-${String(invoice.id).padStart(6, '0')}`;

  document.getElementById('invClearBtn').style.display = 'none';
  document.getElementById('invSaveBtn').style.display = '';
  document.getElementById('invSaveBtn').textContent = '💾 Update Invoice';
  document.getElementById('invPrintBtn').style.display = '';
  document.getElementById('invDownloadBtn').style.display = '';
  document.getElementById('invNewBtn').style.display = '';

  renderInvoiceItems();
  checkInvoiceUnlock();
}

// Lock the sheet into its clean "printed" look (disabled fields, text cells)
// for printing / JPEG capture, then hand it back fully editable.
function setInvoiceOutputMode(on) {
  invoiceOutputMode = on;
  INVOICE_FORM_FIELD_IDS.forEach((id) => { document.getElementById(id).disabled = on; });
  renderInvoiceItems();
  if (!on) checkInvoiceUnlock();
}

async function printInvoice() {
  if (!(await ensureInvoiceSaved())) return;
  setInvoiceOutputMode(true);
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    setInvoiceOutputMode(false);
  };
  window.addEventListener('afterprint', restore, { once: true });
  window.print();
  // Some mobile browsers don't fire afterprint; never leave the form locked.
  setTimeout(restore, 1500);
}

// html2canvas draws <input>/<select> as a single clipped line, which on
// phones cuts letters in half. Before capturing, every field in the cloned
// invoice is swapped for a plain text box styled like the original field.
function tagInvoiceFieldsForCapture(doc) {
  doc.querySelectorAll('input, select, textarea').forEach((el, i) => { el.dataset.capIdx = i; });
}

function fieldDisplayText(el) {
  if (el.tagName === 'SELECT') return el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : '';
  if (el.type === 'date') return el.value ? formatBillDate(el.value) : '';
  if (el.type === 'number' && el.step === '0.01' && el.value !== '') return formatRs(el.value).replace('Rs ', '');
  if (el.id === 'invDiscount' || el.id === 'invAdvance') return formatRs(el.value).replace('Rs ', '');
  return el.value;
}

function replaceFieldsWithText(clonedDoc, originalDoc) {
  const copyProps = [
    'font-size', 'font-weight', 'font-family', 'letter-spacing', 'color', 'text-align',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-style', 'border-color', 'border-radius', 'background-color'
  ];
  originalDoc.querySelectorAll('[data-cap-idx]').forEach((orig) => {
    const clone = clonedDoc.querySelector(`[data-cap-idx="${orig.dataset.capIdx}"]`);
    if (!clone || orig.type === 'hidden') return;
    const cs = window.getComputedStyle(orig);
    const box = clonedDoc.createElement('div');
    copyProps.forEach((p) => box.style.setProperty(p, cs.getPropertyValue(p)));
    box.style.boxSizing = 'border-box';
    box.style.width = orig.offsetWidth + 'px';
    box.style.minHeight = orig.offsetHeight + 'px';
    box.style.flex = cs.getPropertyValue('flex');
    box.style.minWidth = '0';
    box.style.lineHeight = '1.35';
    // Names/addresses wrap onto more lines; numbers and dates stay on one line.
    const wraps = orig.type === 'text' || orig.tagName === 'TEXTAREA';
    box.style.whiteSpace = wraps ? 'normal' : 'nowrap';
    if (wraps) box.style.overflowWrap = 'anywhere';
    box.style.display = 'flex';
    box.style.alignItems = 'center';
    box.style.justifyContent = { center: 'center', right: 'flex-end', end: 'flex-end' }[cs.textAlign] || 'flex-start';
    box.textContent = fieldDisplayText(orig);
    clone.replaceWith(box);
  });
}

function cropCanvasHeight(source, height) {
  if (height >= source.height) return source;
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = height;
  out.getContext('2d').drawImage(source, 0, 0, source.width, height, 0, 0, source.width, height);
  return out;
}

async function downloadInvoiceImage() {
  const btn = document.getElementById('invDownloadBtn');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Preparing...';

  try {
    if (!(await ensureInvoiceSaved())) return;
    setInvoiceOutputMode(true);
    const doc = document.getElementById('invoiceDoc');
    const scale = 2;
    let contentHeight = doc.offsetHeight;
    tagInvoiceFieldsForCapture(doc);
    const fullCanvas = await html2canvas(doc, {
      scale,
      backgroundColor: '#ffffff',
      useCORS: true,
      width: doc.offsetWidth,
      height: doc.offsetHeight,
      windowWidth: Math.max(doc.offsetWidth + 48, document.documentElement.clientWidth),
      scrollX: 0,
      scrollY: -window.scrollY,
      ignoreElements: (el) => el.classList && el.classList.contains('no-print'),
      onclone: (clonedDoc) => {
        replaceFieldsWithText(clonedDoc, doc);
        // Drop the fixed A4 min-height in the copy so the sheet ends right
        // after the signature footer, then remember that height to crop to.
        const clonedSheet = clonedDoc.getElementById('invoiceDoc');
        clonedSheet.classList.add('inv-capturing');
        contentHeight = Math.min(clonedSheet.offsetHeight, doc.offsetHeight);
      }
    });
    const canvas = cropCanvasHeight(fullCanvas, Math.ceil(contentHeight * scale));
    const link = document.createElement('a');
    link.download = `Invoice-INV-${String(currentInvoiceId).padStart(6, '0')}.jpg`;
    link.href = canvas.toDataURL('image/jpeg', 0.95);
    link.click();
  } catch (err) {
    alert('Could not generate the invoice image: ' + err.message);
  } finally {
    if (invoiceOutputMode) setInvoiceOutputMode(false);
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

// ================= INVOICE HISTORY MODAL =================

function initInvoiceHistoryModal() {
  const overlay = document.getElementById('invoiceHistoryModal');
  document.getElementById('invoiceHistoryCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));
  document.getElementById('invoiceHistoryBtn').addEventListener('click', openInvoiceHistoryModal);

  const search = document.getElementById('invoiceHistorySearch');
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => loadInvoiceHistory(search.value.trim()), 300);
  });

  document.getElementById('invoiceHistoryTableBody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr');
    if (!tr) return;
    openInvoiceForViewing(Number(tr.dataset.id));
  });
}

function openInvoiceHistoryModal() {
  document.getElementById('invoiceHistorySearch').value = '';
  document.getElementById('invoiceHistoryModal').classList.add('open');
  loadInvoiceHistory('');
}

async function loadInvoiceHistory(keyword) {
  const tbody = document.getElementById('invoiceHistoryTableBody');
  const empty = document.getElementById('invoiceHistoryEmptyState');
  const total = document.getElementById('invoiceHistoryTotal');

  try {
    const query = keyword ? `?q=${encodeURIComponent(keyword)}` : '';
    const rows = await API.get('/invoices' + query);
    tbody.innerHTML = '';

    if (rows.length === 0) {
      empty.style.display = 'block';
      total.textContent = '';
      return;
    }
    empty.style.display = 'none';

    rows.forEach((r) => {
      const tr = document.createElement('tr');
      tr.dataset.id = r.id;
      tr.innerHTML = `
        <td>INV-${String(r.id).padStart(6, '0')}</td>
        <td>${escapeHtml(r.customer_name)}</td>
        <td>${escapeHtml(r.customer_mobile)}</td>
        <td>${formatBillDate(String(r.invoice_date).slice(0, 10))}</td>
        <td>${formatRs(r.final_amount)}</td>
        <td>${formatRs(r.balance_due)}</td>
        <td>${escapeHtml(r.created_by)}</td>
      `;
      tbody.appendChild(tr);
    });
    total.textContent = `${rows.length} Invoice(s) — tap a row to view`;
  } catch (err) {
    total.textContent = 'Error: ' + err.message;
  }
}

async function openInvoiceForViewing(id) {
  try {
    const invoice = await API.get('/invoices/' + id);
    resetInvoiceForm();
    setInvoiceSignature(invoice.created_by_admin);

    document.getElementById('invCustomerName').value = invoice.customer_name;
    document.getElementById('invCustomerMobile').value = invoice.customer_mobile;
    document.getElementById('invCustomerAddress').value = invoice.customer_address;
    document.getElementById('invMakerValue').textContent = invoice.created_by || '—';
    document.getElementById('invDate').value = String(invoice.invoice_date).slice(0, 10);
    document.getElementById('invDiscount').value = invoice.discount;
    document.getElementById('invAdvance').value = invoice.advance_paid;

    invoiceItems = invoice.items.map((it) => {
      invoiceRowCounter += 1;
      return {
        rowId: invoiceRowCounter,
        product_id: it.product_id,
        item_name: it.item_name,
        warranty_years: parseInt(it.warranty, 10) || 0,
        quantity: it.quantity,
        unit_price: it.unit_price
      };
    });

    renderInvoiceItems();
    recalcInvoiceTotals();
    enterInvoiceSavedMode(invoice);
    // Customer type isn't stored with the invoice, so don't show a guess.
    document.querySelectorAll('input[name="invCustomerType"]').forEach((r) => { r.checked = false; });

    document.getElementById('invoiceHistoryModal').classList.remove('open');
    document.getElementById('invoiceModal').classList.add('open');
  } catch (err) {
    alert(err.message);
  }
}
