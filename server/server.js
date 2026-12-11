// server.js
// DC STOCK MANAGER - Web/Mobile Version
// Serves the frontend (public/) and the JSON API that replicates
// database_functions.py's DatabaseFunctions class.

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const authRoutes = require('./routes/auth');
const productRoutes = require('./routes/products');
const userRoutes = require('./routes/users');
const activityRoutes = require('./routes/activity');
const imageRoutes = require('./routes/images');
const customerBillsRoutes = require('./routes/customerBills');
const invoiceRoutes = require('./routes/invoices');
const wifiNumbersRoutes = require('./routes/wifiNumbers');
const simStockRoutes = require('./routes/simStock');
const toolsRoutes = require('./routes/tools');
const profileRoutes = require('./routes/profile');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve the frontend
// NOTE: in this repo, "public" sits next to "server" (not inside it),
// so we go up one level from this file's folder to find it.
app.use(express.static(path.join(__dirname, '..', 'public')));
// Product photos uploaded from the app after the last deploy aren't on this
// server's disk yet: fetch those from the GitHub repo instead.
app.get('/images/:name', imageRoutes.serveFromGitHub);

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/users', userRoutes);
app.use('/api/activity', activityRoutes);
app.use('/api/images', imageRoutes);
app.use('/api/customer-bills', customerBillsRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/wifi-numbers', wifiNumbersRoutes);
app.use('/api/sim-stock', simStockRoutes);
app.use('/api/tools', toolsRoutes);
app.use('/api/profile', profileRoutes);

app.listen(PORT, () => {
  console.log(`DC STOCK MANAGER running at http://localhost:${PORT}`);
  require('./dbFunctions')
    .repairBlankAdminRole()
    .then((n) => { if (n) console.log('Restored the Admin role on the "admin" account.'); })
    .catch((err) => console.error('Admin role repair failed:', err.message));
});
