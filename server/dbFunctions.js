// dbFunctions.js
// Direct equivalent of your Tkinter app's database_functions.py
// Same queries, same table/column names, just written as async JS instead
// of Python + mysql.connector.

const bcrypt = require("bcryptjs");
const pool = require("./db");

// Usernames of Admin accounts - used to hide Admin-made invoices from staff.
const ADMIN_USERNAMES_SQL = `SELECT username FROM users WHERE LOWER(TRIM(role)) = 'admin'`;

// Columns returned for a tool, including any change/delete request
// waiting for Admin.
const TOOL_COLUMNS = `id, name, quantity, image_path, updated_by, updated_at,
  pending_action, pending_name, pending_quantity, pending_image_path, requested_by, request_reason`;
// Columns returned for each extra photo of a tool, with any delete request.
const TOOL_PHOTO_COLUMNS = `id, image_path, added_by, created_at, delete_requested_by, delete_reason`;

const DatabaseFunctions = {
  // ==========================
  // PRODUCTS
  // ==========================

  async getAllProducts() {
    const [rows] = await pool.query(`
      SELECT id, category, product_name, \`condition\`, price,
             stock_count, created_by, image_path
      FROM product
      ORDER BY category, product_name
    `);
    return rows;
  },

  async getProductsByCategory(category) {
    const [rows] = await pool.query(
      `
      SELECT id, category, product_name, \`condition\`, price,
             stock_count, created_by, image_path
      FROM product
      WHERE category = ?
      ORDER BY product_name
    `,
      [category]
    );
    return rows;
  },

  async searchProducts(keyword) {
    const like = `%${keyword}%`;
    const [rows] = await pool.query(
      `
      SELECT id, category, product_name, \`condition\`, price,
             stock_count, created_by, image_path
      FROM product
      WHERE category LIKE ? OR product_name LIKE ?
      ORDER BY category, product_name
    `,
      [like, like]
    );
    return rows;
  },

  async getProductById(id) {
    const [rows] = await pool.query(`SELECT * FROM product WHERE id = ?`, [
      id,
    ]);
    return rows[0] || null;
  },

  async addProduct({
    category,
    product_name,
    condition,
    price,
    stock_count,
    created_by,
    image_path = "",
  }) {
    const [result] = await pool.query(
      `
      INSERT INTO product
        (category, product_name, \`condition\`, price, stock_count, created_by, image_path)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
      [category, product_name, condition, price, stock_count, created_by, image_path]
    );
    return result.insertId;
  },

  async updateProduct(
    id,
    { category, product_name, condition, price, stock_count, created_by, image_path = "" }
  ) {
    const [result] = await pool.query(
      `
      UPDATE product
      SET category=?, product_name=?, \`condition\`=?, price=?,
          stock_count=?, created_by=?, image_path=?
      WHERE id=?
    `,
      [category, product_name, condition, price, stock_count, created_by, image_path, id]
    );
    return result.affectedRows;
  },

  async updateStock(id, stock) {
    await pool.query(`UPDATE product SET stock_count=? WHERE id=?`, [stock, id]);
  },

  async deleteProduct(id) {
    const [result] = await pool.query(`DELETE FROM product WHERE id=?`, [id]);
    return result.affectedRows;
  },

  async getOutOfStockProducts() {
    const [rows] = await pool.query(`
      SELECT id, category, product_name, \`condition\`, price,
             stock_count, created_by, image_path
      FROM product
      WHERE stock_count = 0
      ORDER BY product_name
    `);
    return rows;
  },

  async getDashboardCounts() {
    const [[{ total_products }]] = await pool.query(
      `SELECT COUNT(*) AS total_products FROM product`
    );
    const [[{ total_stock }]] = await pool.query(
      `SELECT IFNULL(SUM(stock_count),0) AS total_stock FROM product`
    );
    const [[{ low_stock }]] = await pool.query(
      `SELECT COUNT(*) AS low_stock FROM product WHERE stock_count <= 5 AND stock_count > 0`
    );
    const [[{ out_of_stock }]] = await pool.query(
      `SELECT COUNT(*) AS out_of_stock FROM product WHERE stock_count = 0`
    );
    return { total_products, total_stock, low_stock, out_of_stock };
  },

  // ==========================
  // USERS
  // ==========================

  async getAllUsers() {
    const [rows] = await pool.query(`
      SELECT id, full_name, username, role, status
      FROM users
      ORDER BY id
    `);
    return rows;
  },

  async getUserById(id) {
    const [rows] = await pool.query(`SELECT * FROM users WHERE id=?`, [id]);
    return rows[0] || null;
  },

  async getUserByUsername(username) {
    const [rows] = await pool.query(
      `SELECT id, full_name, username, role, status FROM users WHERE username=?`,
      [username]
    );
    return rows[0] || null;
  },

  async addUser({ full_name, username, password, role, status }) {
    const hashed = await bcrypt.hash(password, 10);
    const [result] = await pool.query(
      `
      INSERT INTO users (full_name, username, password, role, status)
      VALUES (?, ?, ?, ?, ?)
    `,
      [full_name, username, hashed, role, status]
    );
    return result.insertId;
  },

  // Leaving `password` blank on an edit keeps the existing password -
  // matches the dashboard's "Edit User" form, which always shows the
  // password field empty rather than round-tripping the hash.
  async updateUser(id, { full_name, username, password, role, status }) {
    if (password && password.trim()) {
      const hashed = await bcrypt.hash(password.trim(), 10);
      await pool.query(
        `UPDATE users SET full_name=?, username=?, password=?, role=?, status=? WHERE id=?`,
        [full_name, username, hashed, role, status, id]
      );
    } else {
      await pool.query(
        `UPDATE users SET full_name=?, username=?, role=?, status=? WHERE id=?`,
        [full_name, username, role, status, id]
      );
    }
  },

  async getUserStatus(id) {
    const [rows] = await pool.query(`SELECT status FROM users WHERE id=?`, [id]);
    return rows[0] ? rows[0].status : null;
  },

  async updateUserStatus(id, status) {
    await pool.query(`UPDATE users SET status=? WHERE id=?`, [status, id]);
  },

  // Profile photo: users.photo_path holds images/profile-<name>-<id>.jpg
  // (the photo itself is in public/images in the GitHub repo). The column is
  // added on first use if the table doesn't have it yet.
  ensureUserPhotoColumn() {
    if (!this._userPhotoReady) {
      this._userPhotoReady = pool
        .query(
          `SELECT column_name AS name FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'photo_path'`
        )
        .then(async ([cols]) => {
          if (!cols.length) {
            await pool.query(`ALTER TABLE users ADD COLUMN photo_path VARCHAR(255) NULL`);
          }
        })
        .catch((err) => {
          this._userPhotoReady = null; // try again next time
          throw err;
        });
    }
    return this._userPhotoReady;
  },

  async getUserPhoto(username) {
    await this.ensureUserPhotoColumn();
    const [rows] = await pool.query(`SELECT photo_path FROM users WHERE username=?`, [username]);
    return rows[0] ? rows[0].photo_path || null : null;
  },

  async setUserPhoto(username, photoPath) {
    await this.ensureUserPhotoColumn();
    await pool.query(`UPDATE users SET photo_path=? WHERE username=?`, [photoPath, username]);
  },

  // One-off repair, run at startup: an old Edit User bug could save a blank
  // role, which locked the "admin" account out of everything Admin-only.
  // Puts Admin back on that one account only if its role is blank.
  async repairBlankAdminRole() {
    const [result] = await pool.query(
      `UPDATE users SET role='Admin'
       WHERE LOWER(TRIM(username))='admin' AND TRIM(IFNULL(role,''))=''`
    );
    return result.affectedRows;
  },

  async deleteUser(id) {
    await pool.query(`DELETE FROM users WHERE id=?`, [id]);
  },

  // ==========================
  // ACTIVITY LOG
  // ==========================

  // type: "used" (Stock OUT), "in" (Stock IN), "invoice", "product" (add/update/delete)
  // hideAdminInvoices: staff don't see "Created Invoice" lines logged by Admins.
  async getRecentActivities(limit = 1000, keyword = "", type = "", hideAdminInvoices = false) {
    let sql = `
      SELECT created_at, username, activity
      FROM activity_log
    `;
    const where = [];
    const params = [];
    if (keyword) {
      const like = `%${keyword}%`;
      where.push(`(username LIKE ? OR activity LIKE ?)`);
      params.push(like, like);
    }
    const typePatterns = {
      used: ["Stock OUT :%"],
      in: ["Stock IN :%"],
      invoice: ["Created Invoice%", "Updated Invoice%"],
      product: ["Added Product%", "Updated Product%", "Deleted Product%"],
    };
    if (typePatterns[type]) {
      where.push(`(${typePatterns[type].map(() => "activity LIKE ?").join(" OR ")})`);
      params.push(...typePatterns[type]);
    }
    if (hideAdminInvoices) {
      where.push(
        `NOT ((activity LIKE 'Created Invoice%' OR activity LIKE 'Updated Invoice%') AND username IN (${ADMIN_USERNAMES_SQL}))`
      );
    }
    if (where.length) sql += ` WHERE ${where.join(" AND ")} `;
    sql += ` ORDER BY id DESC LIMIT ?`;
    params.push(limit);
    const [rows] = await pool.query(sql, params);
    return rows;
  },

  async countActivities() {
    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM activity_log`);
    return Number(total);
  },

  // Monthly Stock IN / Stock OUT totals of one product (the "Running"
  // button), added up from the "Stock IN : Name (10 -> 15)" lines that every
  // stock update writes to activity_log. Lines only hold the product's name,
  // so products sharing a name also share their totals (sameNameCount > 1).
  // closing = stock after the month's last update. Returns null if the
  // product doesn't exist.
  async getProductMonthly(id) {
    const [products] = await pool.query(
      `SELECT id, category, product_name, \`condition\`, stock_count FROM product WHERE id = ?`,
      [id]
    );
    const product = products[0];
    if (!product) return null;

    const [[{ same }]] = await pool.query(
      `SELECT COUNT(*) AS same FROM product WHERE product_name = ?`,
      [product.product_name]
    );
    const inStart = `Stock IN : ${product.product_name} (`;
    const outStart = `Stock OUT : ${product.product_name} (`;
    const [rows] = await pool.query(
      `SELECT created_at, activity FROM activity_log
       WHERE LEFT(activity, CHAR_LENGTH(?)) = ? OR LEFT(activity, CHAR_LENGTH(?)) = ?
       ORDER BY id`,
      [inStart, inStart, outStart, outStart]
    );

    const months = new Map();
    for (const row of rows) {
      const line = row.activity.split(" | Comment: ")[0];
      const start = line.startsWith(inStart) ? inStart : line.startsWith(outStart) ? outStart : null;
      if (!start) continue;
      // Only "10 -> 15)" may follow, so "Camera" doesn't pick up "Camera (White)".
      const m = /^(-?\d+)\s*\u2192\s*(-?\d+)\)\s*$/.exec(line.slice(start.length));
      if (!m) continue;
      const key = String(row.created_at).slice(0, 7); // "2026-12"
      if (!months.has(key)) months.set(key, { month: key, in: 0, out: 0, closing: null });
      const month = months.get(key);
      const change = Math.abs(Number(m[2]) - Number(m[1]));
      if (start === inStart) month.in += change;
      else month.out += change;
      month.closing = Number(m[2]);
    }

    return {
      product,
      sameNameCount: Number(same),
      months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    };
  },

  async logActivity(username, activity) {
    await pool.query(
      `INSERT INTO activity_log (username, activity) VALUES (?, ?)`,
      [username, activity]
    );
  },

  // ==========================
  // CUSTOMER BILLS
  // ==========================

  // Matches on customer name OR the bill date formatted the same way it
  // appears in the source spreadsheet (e.g. "6/21/2023"), so typing either
  // a name fragment or a date finds the right rows.
  async searchCustomerBills(keyword) {
    const like = `%${keyword.toLowerCase()}%`;
    const [rows] = await pool.query(
      `
      SELECT id, customer_name, bill_date
      FROM customer_bills
      WHERE LOWER(customer_name) LIKE ?
         OR DATE_FORMAT(bill_date, '%c/%e/%Y') LIKE ?
         OR DATE_FORMAT(bill_date, '%Y-%m-%d') LIKE ?
      ORDER BY customer_name, bill_date
      LIMIT 200
    `,
      [like, like, like]
    );
    return rows;
  },

  async addCustomerBill({ customer_name, bill_date }) {
    const [result] = await pool.query(
      `INSERT INTO customer_bills (customer_name, bill_date) VALUES (?, ?)`,
      [customer_name, bill_date]
    );
    return result.insertId;
  },

  // ==========================
  // WIFI NUMBERS
  // ==========================

  // Matches on code, number, or name so typing any part of what's on
  // screen (router code, sim number, or the customer/note text) finds it.
  async searchWifiNumbers(keyword) {
    const like = `%${keyword.toLowerCase()}%`;
    const [rows] = await pool.query(
      `
      SELECT id, code, number, name
      FROM wifi_numbers
      WHERE LOWER(code) LIKE ?
         OR LOWER(number) LIKE ?
         OR LOWER(name) LIKE ?
      ORDER BY name, number
      LIMIT 200
    `,
      [like, like, like]
    );
    return rows;
  },

  async addWifiNumber({ code, number, name }) {
    const [result] = await pool.query(
      `INSERT INTO wifi_numbers (code, number, name) VALUES (?, ?, ?)`,
      [code, number, name]
    );
    return result.insertId;
  },

  // ==========================
  // SIM STOCK
  // ==========================

  // The table is also in schema.sql, but it's created here on first use
  // too, so the SIM Stock button works on an existing database without a
  // manual SQL step. Runs once per server start.
  ensureSimStockTable() {
    if (!this._simStockReady) {
      this._simStockReady = pool
        .query(
          `
          CREATE TABLE IF NOT EXISTS sim_stock (
              id INT AUTO_INCREMENT PRIMARY KEY,
              sim_code VARCHAR(50) NOT NULL,
              status VARCHAR(20) NOT NULL DEFAULT 'New',
              number VARCHAR(30),
              comment VARCHAR(500),
              updated_by VARCHAR(100),
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
              pending_action VARCHAR(10) NULL,
              requested_by VARCHAR(100) NULL,
              request_reason VARCHAR(200) NULL,
              UNIQUE KEY uq_sim_stock_code (sim_code)
          )
        `
        )
        // Databases created before the approval feature lack the request
        // columns: add whichever are missing.
        .then(async () => {
          const [cols] = await pool.query(
            `SELECT column_name AS name FROM information_schema.columns
             WHERE table_schema = DATABASE() AND table_name = 'sim_stock'`
          );
          const have = new Set(cols.map((c) => String(c.name).toLowerCase()));
          const wanted = {
            pending_action: "VARCHAR(10) NULL",
            requested_by: "VARCHAR(100) NULL",
            request_reason: "VARCHAR(200) NULL",
          };
          for (const [name, type] of Object.entries(wanted)) {
            if (!have.has(name)) {
              await pool.query(`ALTER TABLE sim_stock ADD COLUMN ${name} ${type}`);
            }
          }
        })
        .catch((err) => {
          this._simStockReady = null; // retry on the next request
          throw err;
        });
    }
    return this._simStockReady;
  },

  // New SIMs first (they're the ones still in stock), then by code.
  async listSimStock() {
    await this.ensureSimStockTable();
    const [rows] = await pool.query(
      `
      SELECT id, sim_code, status, number, comment, updated_by, updated_at,
             pending_action, requested_by, request_reason
      FROM sim_stock
      ORDER BY status = 'Activated', sim_code
    `
    );
    return rows;
  },

  async getSim(id) {
    await this.ensureSimStockTable();
    const [rows] = await pool.query(
      `SELECT id, sim_code, status, number, comment, pending_action, requested_by, request_reason
       FROM sim_stock WHERE id = ?`,
      [id]
    );
    return rows[0] || null;
  },

  // pendingAction: null (Admin adds go straight in) or 'add' (staff adds
  // wait for Admin approval).
  async addSim({ sim_code, status, number, comment, username, pendingAction = null }) {
    await this.ensureSimStockTable();
    const [result] = await pool.query(
      `INSERT INTO sim_stock (sim_code, status, number, comment, updated_by, pending_action, requested_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [sim_code, status, number, comment, username, pendingAction, pendingAction ? username : null]
    );
    return result.insertId;
  },

  // Marks a SIM as waiting for Admin to approve its deletion. Only applies
  // when no other request is already open on it.
  async requestSimDelete(id, { username, reason }) {
    await this.ensureSimStockTable();
    const [result] = await pool.query(
      `UPDATE sim_stock SET pending_action = 'delete', requested_by = ?, request_reason = ?
       WHERE id = ? AND pending_action IS NULL`,
      [username, reason, id]
    );
    return result.affectedRows;
  },

  // Closes an open request without deleting the SIM (approved add or
  // rejected delete).
  async clearSimRequest(id) {
    await this.ensureSimStockTable();
    const [result] = await pool.query(
      `UPDATE sim_stock SET pending_action = NULL, requested_by = NULL, request_reason = NULL WHERE id = ?`,
      [id]
    );
    return result.affectedRows;
  },

  async updateSim(id, { sim_code, status, number, comment, username }) {
    await this.ensureSimStockTable();
    const [result] = await pool.query(
      `UPDATE sim_stock SET sim_code = ?, status = ?, number = ?, comment = ?, updated_by = ? WHERE id = ?`,
      [sim_code, status, number, comment, username, id]
    );
    return result.affectedRows;
  },

  async deleteSim(id) {
    await this.ensureSimStockTable();
    const [result] = await pool.query(`DELETE FROM sim_stock WHERE id = ?`, [id]);
    return result.affectedRows;
  },

  // ==========================
  // TOOLS
  // ==========================

  // Workshop tools: name, how many we have, and a photo. The photo file
  // is saved to public/images in the GitHub repo (via /api/images/upload,
  // like product photos); only its path (images/tool-....jpg) is kept here.
  // Created on first use, like sim_stock.
  ensureToolsTable() {
    if (!this._toolsReady) {
      this._toolsReady = pool
        .query(
          `
          CREATE TABLE IF NOT EXISTS tools (
              id INT AUTO_INCREMENT PRIMARY KEY,
              name VARCHAR(100) NOT NULL,
              quantity INT NOT NULL DEFAULT 0,
              image_path VARCHAR(255) NULL,
              updated_by VARCHAR(100),
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
              pending_action VARCHAR(10) NULL,
              pending_name VARCHAR(100) NULL,
              pending_quantity INT NULL,
              pending_image_path VARCHAR(255) NULL,
              requested_by VARCHAR(100) NULL,
              request_reason VARCHAR(200) NULL,
              UNIQUE KEY uq_tools_name (name)
          )
        `
        )
        // Tables created before the approval feature lack the request
        // columns: add whichever are missing.
        .then(async () => {
          const [cols] = await pool.query(
            `SELECT column_name AS name FROM information_schema.columns
             WHERE table_schema = DATABASE() AND table_name = 'tools'`
          );
          const have = new Set(cols.map((c) => String(c.name).toLowerCase()));
          const wanted = {
            pending_action: "VARCHAR(10) NULL",
            pending_name: "VARCHAR(100) NULL",
            pending_quantity: "INT NULL",
            pending_image_path: "VARCHAR(255) NULL",
            requested_by: "VARCHAR(100) NULL",
            request_reason: "VARCHAR(200) NULL",
          };
          for (const [name, type] of Object.entries(wanted)) {
            if (!have.has(name)) {
              await pool.query(`ALTER TABLE tools ADD COLUMN ${name} ${type}`);
            }
          }
          // More photos of one tool (e.g. one per driller), besides its
          // main photo in tools.image_path.
          await pool.query(`
            CREATE TABLE IF NOT EXISTS tool_photos (
                id INT AUTO_INCREMENT PRIMARY KEY,
                tool_id INT NOT NULL,
                image_path VARCHAR(255) NOT NULL,
                added_by VARCHAR(100),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                delete_requested_by VARCHAR(100) NULL,
                delete_reason VARCHAR(200) NULL,
                KEY idx_tool_photos_tool (tool_id)
            )
          `);
        })
        .catch((err) => {
          this._toolsReady = null; // retry on the next request
          throw err;
        });
    }
    return this._toolsReady;
  },

  // Each tool comes with photos: its extra photos, oldest first, each
  // { id, image_path, added_by, created_at, delete_requested_by, delete_reason }
  // (delete_requested_by set = a non-Admin asked to delete it).
  async listTools() {
    await this.ensureToolsTable();
    const [rows] = await pool.query(
      `SELECT ${TOOL_COLUMNS} FROM tools ORDER BY name`
    );
    const [photos] = await pool.query(
      `SELECT tool_id, ${TOOL_PHOTO_COLUMNS} FROM tool_photos ORDER BY id`
    );
    const byTool = new Map(rows.map((t) => [t.id, (t.photos = [])]));
    for (const { tool_id, ...photo } of photos) {
      const list = byTool.get(tool_id);
      if (list) list.push(photo);
    }
    return rows;
  },

  async getTool(id) {
    await this.ensureToolsTable();
    const [rows] = await pool.query(
      `SELECT ${TOOL_COLUMNS} FROM tools WHERE id = ?`,
      [id]
    );
    if (!rows[0]) return null;
    const [photos] = await pool.query(
      `SELECT ${TOOL_PHOTO_COLUMNS} FROM tool_photos WHERE tool_id = ? ORDER BY id`,
      [id]
    );
    return { ...rows[0], photos };
  },

  // A non-Admin asks to delete a photo; waits for Admin. Only if no
  // request is already open on it.
  async requestToolPhotoDelete(photoId, { username, reason }) {
    await this.ensureToolsTable();
    const [result] = await pool.query(
      `UPDATE tool_photos SET delete_requested_by = ?, delete_reason = ?
       WHERE id = ? AND delete_requested_by IS NULL`,
      [username, reason, photoId]
    );
    return result.affectedRows;
  },

  async clearToolPhotoRequest(photoId) {
    await this.ensureToolsTable();
    const [result] = await pool.query(
      `UPDATE tool_photos SET delete_requested_by = NULL, delete_reason = NULL WHERE id = ?`,
      [photoId]
    );
    return result.affectedRows;
  },

  // One photo = one more piece: saves the photo and adds 1 to the count,
  // together (both or neither).
  async addToolPhoto(toolId, imagePath, username) {
    await this.ensureToolsTable();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [result] = await conn.query(
        `INSERT INTO tool_photos (tool_id, image_path, added_by) VALUES (?, ?, ?)`,
        [toolId, imagePath, username]
      );
      await conn.query(
        `UPDATE tools SET quantity = quantity + 1, updated_by = ? WHERE id = ?`,
        [username, toolId]
      );
      await conn.commit();
      return result.insertId;
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  },

  async deleteToolPhoto(photoId) {
    await this.ensureToolsTable();
    const [result] = await pool.query(`DELETE FROM tool_photos WHERE id = ?`, [photoId]);
    return result.affectedRows;
  },

  // True if any product or tool still shows this image file, so it must
  // stay in GitHub.
  async isImageInUse(imagePath) {
    await this.ensureToolsTable();
    const [rows] = await pool.query(
      `SELECT 1 FROM products WHERE image_path = ?
       UNION ALL SELECT 1 FROM tools WHERE image_path = ? OR pending_image_path = ?
       UNION ALL SELECT 1 FROM tool_photos WHERE image_path = ?
       LIMIT 1`,
      [imagePath, imagePath, imagePath, imagePath]
    );
    return rows.length > 0;
  },

  async addTool({ name, quantity, image_path, username }) {
    await this.ensureToolsTable();
    const [result] = await pool.query(
      `INSERT INTO tools (name, quantity, image_path, updated_by) VALUES (?, ?, ?, ?)`,
      [name, quantity, image_path, username]
    );
    return result.insertId;
  },

  // image_path: a new path to replace it, null to remove it, undefined to keep it.
  async updateTool(id, { name, quantity, image_path, username }) {
    await this.ensureToolsTable();
    const keepPhoto = image_path === undefined;
    const [result] = await pool.query(
      `UPDATE tools SET name = ?, quantity = ?, ${keepPhoto ? "" : "image_path = ?, "}updated_by = ? WHERE id = ?`,
      keepPhoto ? [name, quantity, username, id] : [name, quantity, image_path, username, id]
    );
    return result.affectedRows;
  },

  // +/- buttons: changes the count in one statement (never below 0), so
  // two people tapping at once can't overwrite each other.
  async changeToolQuantity(id, change, username) {
    await this.ensureToolsTable();
    const [result] = await pool.query(
      `UPDATE tools SET quantity = GREATEST(quantity + ?, 0), updated_by = ? WHERE id = ?`,
      [change, username, id]
    );
    return result.affectedRows;
  },

  async deleteTool(id) {
    await this.ensureToolsTable();
    const [result] = await pool.query(`DELETE FROM tools WHERE id = ?`, [id]);
    await pool.query(`DELETE FROM tool_photos WHERE tool_id = ?`, [id]);
    return result.affectedRows;
  },

  // A non-Admin's change waits here for Admin. Each pending_* value is
  // NULL for "no change"; pending_image_path '' means "remove the photo".
  // Only applies when no other request is already open on the tool.
  async requestToolChange(id, { name, quantity, image_path, username, reason }) {
    await this.ensureToolsTable();
    const [result] = await pool.query(
      `UPDATE tools SET pending_action = 'change', pending_name = ?, pending_quantity = ?,
              pending_image_path = ?, requested_by = ?, request_reason = ?
       WHERE id = ? AND pending_action IS NULL`,
      [name, quantity, image_path, username, reason, id]
    );
    return result.affectedRows;
  },

  async requestToolDelete(id, { username, reason }) {
    await this.ensureToolsTable();
    const [result] = await pool.query(
      `UPDATE tools SET pending_action = 'delete', pending_name = NULL, pending_quantity = NULL,
              pending_image_path = NULL, requested_by = ?, request_reason = ?
       WHERE id = ? AND pending_action IS NULL`,
      [username, reason, id]
    );
    return result.affectedRows;
  },

  // Admin approved a change request: apply it and close the request.
  async applyToolChange(id, username) {
    await this.ensureToolsTable();
    const [result] = await pool.query(
      `UPDATE tools SET
              name = COALESCE(pending_name, name),
              quantity = COALESCE(pending_quantity, quantity),
              image_path = CASE WHEN pending_image_path IS NULL THEN image_path
                                WHEN pending_image_path = '' THEN NULL
                                ELSE pending_image_path END,
              updated_by = ?,
              pending_action = NULL, pending_name = NULL, pending_quantity = NULL,
              pending_image_path = NULL, requested_by = NULL, request_reason = NULL
       WHERE id = ? AND pending_action = 'change'`,
      [username, id]
    );
    return result.affectedRows;
  },

  async clearToolRequest(id) {
    await this.ensureToolsTable();
    const [result] = await pool.query(
      `UPDATE tools SET pending_action = NULL, pending_name = NULL, pending_quantity = NULL,
              pending_image_path = NULL, requested_by = NULL, request_reason = NULL
       WHERE id = ?`,
      [id]
    );
    return result.affectedRows;
  },

  // ==========================
  // INVOICES
  // ==========================

  // Powers the "Invoice History" button - lists saved invoice headers,
  // optionally filtered by customer name/mobile. Admin sees every invoice;
  // staff (includeAdminInvoices=false) only see invoices made by non-admins.
  async getAllInvoices(keyword, includeAdminInvoices = true) {
    let sql = `
      SELECT id, customer_name, customer_mobile, invoice_date, final_amount,
             balance_due, created_by, created_at
      FROM invoices
    `;
    const where = [];
    const params = [];
    if (keyword) {
      const like = `%${keyword}%`;
      where.push(`(customer_name LIKE ? OR customer_mobile LIKE ?)`);
      params.push(like, like);
    }
    if (!includeAdminInvoices) where.push(`created_by NOT IN (${ADMIN_USERNAMES_SQL})`);
    if (where.length) sql += ` WHERE ${where.join(" AND ")} `;
    sql += ` ORDER BY id DESC LIMIT 500`;
    const [rows] = await pool.query(sql, params);
    return rows;
  },

  async getInvoiceById(id, includeAdminInvoices = true) {
    // created_by_admin drives the Director's signature image on the invoice.
    let sql = `SELECT *, (created_by IN (${ADMIN_USERNAMES_SQL})) AS created_by_admin
               FROM invoices WHERE id=?`;
    if (!includeAdminInvoices) sql += ` AND created_by NOT IN (${ADMIN_USERNAMES_SQL})`;
    const [headerRows] = await pool.query(sql, [id]);
    const header = headerRows[0];
    if (!header) return null;
    header.created_by_admin = Number(header.created_by_admin) === 1;
    const [items] = await pool.query(
      `SELECT product_id, item_name, warranty, quantity, unit_price, line_total
       FROM invoice_items WHERE invoice_id=?`,
      [id]
    );
    return { ...header, items };
  },

  // Inserts the invoice header + line items in one transaction and logs
  // the activity. Does not touch product.stock_count - the Invoice button
  // produces an estimate document, not a stock movement.
  async createInvoice({
    customer_name,
    customer_mobile,
    customer_address,
    invoice_date,
    items,
    discount,
    advance_paid,
    created_by,
  }) {
    const subtotal = items.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
    const finalAmount = Math.max(subtotal - discount, 0);
    const balanceDue = finalAmount - advance_paid;

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [result] = await conn.query(
        `
        INSERT INTO invoices
          (customer_name, customer_mobile, customer_address, invoice_date,
           subtotal, discount, final_amount, advance_paid, balance_due, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          customer_name,
          customer_mobile,
          customer_address,
          invoice_date,
          subtotal,
          discount,
          finalAmount,
          advance_paid,
          balanceDue,
          created_by,
        ]
      );
      const invoiceId = result.insertId;

      for (const it of items) {
        await conn.query(
          `
          INSERT INTO invoice_items
            (invoice_id, product_id, item_name, warranty, quantity, unit_price, line_total)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `,
          [
            invoiceId,
            it.product_id || null,
            it.item_name,
            it.warranty || "",
            it.quantity,
            it.unit_price,
            it.quantity * it.unit_price,
          ]
        );
      }

      await conn.query(`INSERT INTO activity_log (username, activity) VALUES (?, ?)`, [
        created_by,
        `Created Invoice #${invoiceId} : ${customer_name} (Rs. ${finalAmount.toFixed(2)})`,
      ]);

      await conn.commit();

      return {
        id: invoiceId,
        customer_name,
        customer_mobile,
        customer_address,
        invoice_date,
        subtotal,
        discount,
        final_amount: finalAmount,
        advance_paid,
        balance_due: balanceDue,
        created_by,
        items,
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },

  // Overwrites a saved invoice's header and replaces all its line items,
  // keeping the same invoice number and original maker (created_by).
  // Returns null if the invoice doesn't exist or this user may not see it.
  async updateInvoice(
    id,
    { customer_name, customer_mobile, customer_address, invoice_date, items, discount, advance_paid },
    updated_by,
    includeAdminInvoices = true
  ) {
    const subtotal = items.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
    const finalAmount = Math.max(subtotal - discount, 0);
    const balanceDue = finalAmount - advance_paid;

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      let findSql = `SELECT id, created_by FROM invoices WHERE id=?`;
      if (!includeAdminInvoices) findSql += ` AND created_by NOT IN (${ADMIN_USERNAMES_SQL})`;
      findSql += ` FOR UPDATE`;
      const [found] = await conn.query(findSql, [id]);
      if (!found[0]) {
        await conn.rollback();
        return null;
      }
      const invoiceId = found[0].id;
      const createdBy = found[0].created_by;

      await conn.query(
        `
        UPDATE invoices
        SET customer_name=?, customer_mobile=?, customer_address=?, invoice_date=?,
            subtotal=?, discount=?, final_amount=?, advance_paid=?, balance_due=?
        WHERE id=?
      `,
        [
          customer_name,
          customer_mobile,
          customer_address,
          invoice_date,
          subtotal,
          discount,
          finalAmount,
          advance_paid,
          balanceDue,
          invoiceId,
        ]
      );

      await conn.query(`DELETE FROM invoice_items WHERE invoice_id=?`, [invoiceId]);
      for (const it of items) {
        await conn.query(
          `
          INSERT INTO invoice_items
            (invoice_id, product_id, item_name, warranty, quantity, unit_price, line_total)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `,
          [
            invoiceId,
            it.product_id || null,
            it.item_name,
            it.warranty || "",
            it.quantity,
            it.unit_price,
            it.quantity * it.unit_price,
          ]
        );
      }

      await conn.query(`INSERT INTO activity_log (username, activity) VALUES (?, ?)`, [
        updated_by,
        `Updated Invoice #${invoiceId} : ${customer_name} (Rs. ${finalAmount.toFixed(2)})`,
      ]);

      await conn.commit();

      return {
        id: invoiceId,
        customer_name,
        customer_mobile,
        customer_address,
        invoice_date,
        subtotal,
        discount,
        final_amount: finalAmount,
        advance_paid,
        balance_due: balanceDue,
        created_by: createdBy,
        items,
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  },
};

module.exports = DatabaseFunctions;
