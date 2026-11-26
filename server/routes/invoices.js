const express = require("express");
const router = express.Router();
const db = require("../dbFunctions");
const requireAuth = require("../middleware/requireAuth");

// Open to any logged-in user (Admin or staff) - unlike Customer Bill /
// Users, invoice creation isn't gated by requireAdmin. Invoice History is
// open to everyone too, but staff never see invoices made by an Admin.

const isAdmin = (req) => (req.user.role || "").trim().toLowerCase() === "admin";

// Checks the invoice form sent by the browser. Returns { error } or { data }.
function validateInvoiceBody(body) {
  const {
    customer_name,
    customer_mobile,
    customer_address,
    invoice_date,
    items,
    discount,
    advance_paid,
  } = body;

  if (!customer_name || !customer_name.trim()) return { error: "Please enter Customer Name." };
  if (!customer_mobile || !customer_mobile.trim()) return { error: "Please enter Customer Mobile No." };
  if (!customer_address || !customer_address.trim()) return { error: "Please enter Address." };
  if (!invoice_date) return { error: "Please select a Date." };
  if (!Array.isArray(items) || items.length === 0) {
    return { error: "Add at least one item to the invoice." };
  }

  const cleanItems = [];
  for (const it of items) {
    const item_name = (it.item_name || "").trim();
    const quantity = parseInt(it.quantity);
    const unit_price = parseFloat(it.unit_price);

    if (!item_name) return { error: "Every item needs a name." };
    if (!quantity || quantity <= 0) {
      return { error: `Quantity for "${item_name}" must be greater than zero.` };
    }
    if (isNaN(unit_price) || unit_price < 0) {
      return { error: `Unit price for "${item_name}" is invalid.` };
    }

    cleanItems.push({
      product_id: it.product_id || null,
      item_name,
      warranty: (it.warranty || "").trim(),
      quantity,
      unit_price,
    });
  }

  return {
    data: {
      customer_name: customer_name.trim(),
      customer_mobile: customer_mobile.trim(),
      customer_address: customer_address.trim(),
      invoice_date,
      items: cleanItems,
      discount: parseFloat(discount) || 0,
      advance_paid: parseFloat(advance_paid) || 0,
    },
  };
}

// GET /api/invoices?q=keyword - Invoice History.
router.get("/", requireAuth, async (req, res) => {
  try {
    const q = (req.query.q || "").trim();
    res.json(await db.getAllInvoices(q, isAdmin(req)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// GET /api/invoices/:id - Invoice History detail view.
router.get("/:id", requireAuth, async (req, res) => {
  try {
    const invoice = await db.getInvoiceById(req.params.id, isAdmin(req));
    if (!invoice) return res.status(404).json({ error: "Invoice not found." });
    res.json(invoice);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// POST /api/invoices
router.post("/", requireAuth, async (req, res) => {
  const { error, data } = validateInvoiceBody(req.body);
  if (error) return res.status(400).json({ error });

  try {
    const invoice = await db.createInvoice({ ...data, created_by: req.user.username });
    res.status(201).json(invoice);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

// PUT /api/invoices/:id - change a saved invoice (same number, new values).
// Same visibility rule as viewing: staff can't change an Admin's invoice.
router.put("/:id", requireAuth, async (req, res) => {
  const { error, data } = validateInvoiceBody(req.body);
  if (error) return res.status(400).json({ error });

  try {
    const invoice = await db.updateInvoice(req.params.id, data, req.user.username, isAdmin(req));
    if (!invoice) return res.status(404).json({ error: "Invoice not found." });
    res.json(invoice);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

module.exports = router;
