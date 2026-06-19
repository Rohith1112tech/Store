const express = require('express');
const cors = require('cors');
const session = require('express-session');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Trust proxy for secure cookies behind reverse proxies (like Render)
app.set('trust proxy', 1);

// Enable CORS with credential support for session cookies
app.use(cors({
  origin: true,
  credentials: true
}));

app.use(express.json());

const isProduction = process.env.NODE_ENV === 'production';

// Configure Session Middleware
app.use(session({
  secret: 'school_inventory_management_system_secure_secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: isProduction, // True when deployed with HTTPS
    sameSite: isProduction ? 'none' : 'lax', // Allow cross-origin cookies on Netlify/Render
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000 // 24 Hours
  }
}));

// Serve static frontend assets
app.use(express.static(path.join(__dirname, 'public')));

// ----------------------------------------------------
// AUTHENTICATION MIDDLEWARES
// ----------------------------------------------------
function isAuthenticated(req, res, next) {
  if (req.session && req.session.user) {
    next();
  } else {
    res.status(401).json({ error: 'Unauthorized. Please log in.' });
  }
}

function isAdmin(req, res, next) {
  if (req.session && req.session.user && req.session.user.role === 'admin') {
    next();
  } else {
    res.status(403).json({ error: 'Access Denied. Admins only.' });
  }
}

// ----------------------------------------------------
// AUTHENTICATION ROUTES
// ----------------------------------------------------

/**
 * POST /api/auth/login
 * Log in using email and password (plaintext check)
 */
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and Password are required.' });
    }

    const user = await db.getUserByEmail(email.toLowerCase().trim());
    if (!user || user.password !== password) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Check if the user needs to change their password on first login
    if (user.must_change_password) {
      return res.json({ success: true, mustChangePassword: true, email: user.email });
    }

    // Set Session values
    req.session.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role
    };

    res.json({ success: true, user: req.session.user });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

/**
 * POST /api/auth/logout
 * Destroy the current session
 */
app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) {
      console.error('Logout error:', err);
      return res.status(500).json({ error: 'Could not log out.' });
    }
    res.clearCookie('connect.sid'); // Clean cookie
    res.json({ success: true, message: 'Logged out successfully.' });
  });
});

/**
 * GET /api/auth/status
 * Check if a session user is active
 */
app.get('/api/auth/status', (req, res) => {
  if (req.session && req.session.user) {
    res.json({ authenticated: true, user: req.session.user });
  } else {
    res.json({ authenticated: false, user: null });
  }
});

/**
 * POST /api/auth/reset-first-login
 * Change default password on first login
 */
app.post('/api/auth/reset-first-login', async (req, res) => {
  try {
    const { email, oldPassword, newPassword } = req.body;
    if (!email || !oldPassword || !newPassword) {
      return res.status(400).json({ error: 'All fields are required.' });
    }

    const updatedUser = await db.resetFirstLoginPassword({ email, oldPassword, newPassword });
    
    // Auto-login after password reset
    req.session.user = {
      id: updatedUser.id,
      email: updatedUser.email,
      name: updatedUser.name,
      role: updatedUser.role
    };

    res.json({ success: true, user: req.session.user });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

/**
 * POST /api/auth/reset-forgot-password
 * Reset forgotten password using unique 5-digit code
 */
app.post('/api/auth/reset-forgot-password', async (req, res) => {
  try {
    const { email, uniqueCode, newPassword } = req.body;
    if (!email || !uniqueCode || !newPassword) {
      return res.status(400).json({ error: 'All fields are required.' });
    }

    await db.resetForgotPassword({ email, uniqueCode, newPassword });
    res.json({ success: true, message: 'Password reset successfully. You can now log in.' });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// ----------------------------------------------------
// SETUP MASTERS ROUTES
// ----------------------------------------------------

/**
 * GET /api/masters/:table
 * Retrieve list of setup masters
 */
app.get('/api/masters/:table', isAuthenticated, async (req, res) => {
  try {
    const list = await db.getMasterList(req.params.table);
    res.json(list);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

/**
 * POST /api/masters/:table
 * Add a new setup master entry
 */
app.post('/api/masters/:table', isAdmin, async (req, res) => {
  try {
    const item = await db.createMaster(req.params.table, req.body);
    res.status(201).json(item);
  } catch (error) {
    if (error.message.includes('unique') || error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'This entry already exists.' });
    }
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/masters/:table/:id', isAdmin, async (req, res) => {
  try {
    const item = await db.updateMaster(req.params.table, req.params.id, req.body);
    res.json(item);
  } catch (error) {
    if (error.message.includes('unique') || error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'This entry already exists.' });
    }
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/masters/:table/:id', isAdmin, async (req, res) => {
  try {
    await db.deleteMaster(req.params.table, req.params.id);
    res.json({ success: true, message: 'Master entry deleted successfully.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/users
 * Retrieve users master list
 */
app.get('/api/users', isAdmin, async (req, res) => {
  try {
    const list = await db.getUsers();
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

/**
 * POST /api/users
 * Create a new user account
 */
app.post('/api/users', isAdmin, async (req, res) => {
  try {
    const { email, password, role, name } = req.body;
    if (!email || !role || !name) {
      return res.status(400).json({ error: 'Name, email, and role are required.' });
    }
    const newUser = await db.createUser({ email, password, role, name });
    res.status(201).json(newUser);
  } catch (error) {
    if (error.message.includes('unique') || error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'A user with this email already exists.' });
    }
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

/**
 * POST /api/users/import
 * Batch import teacher user accounts
 */
app.post('/api/users/import', isAdmin, async (req, res) => {
  try {
    const { users } = req.body;
    if (!users || !Array.isArray(users)) {
      return res.status(400).json({ error: 'Users list array is required.' });
    }

    const imported = await db.importUsers(users);
    res.status(200).json({
      success: true,
      count: imported.length,
      skipped: users.length - imported.length,
      users: imported
    });
  } catch (error) {
    console.error('User import error:', error);
    res.status(500).json({ error: 'Internal Server Error during import' });
  }
});

app.put('/api/users/:id', isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { email, password, role, name } = req.body;
    if (!email || !password || !role || !name) {
      return res.status(400).json({ error: 'All fields are required.' });
    }
    const updatedUser = await db.updateUser(id, { email, password, role, name });
    res.json(updatedUser);
  } catch (error) {
    if (error.message.includes('unique') || error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'A user with this email already exists.' });
    }
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.delete('/api/users/:id', isAdmin, async (req, res) => {
  try {
    await db.deleteUser(req.params.id);
    res.json({ success: true, message: 'User account deleted successfully.' });
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// Items Master API
app.get('/api/items', isAuthenticated, async (req, res) => {
  try {
    const items = await db.getItems();
    res.json(items);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.post('/api/items', isAdmin, async (req, res) => {
  try {
    const newItem = await db.createItem(req.body);
    res.status(201).json(newItem);
  } catch (error) {
    if (error.message.includes('unique') || error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'An item with this name already exists.' });
    }
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.put('/api/items/:id', isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, group_id, unit_id, low_stock_threshold } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'Name is a required field.' });
    }
    const updated = await db.updateItem(id, { name, description, group_id, unit_id, low_stock_threshold });
    res.json(updated);
  } catch (error) {
    console.error('Error updating item:', error);
    if (error.message.includes('unique') || error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'An item with this name already exists.' });
    }
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.delete('/api/items/:id', isAdmin, async (req, res) => {
  try {
    await db.deleteItem(req.params.id);
    res.json({ success: true, message: 'Item deleted.' });
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// ----------------------------------------------------
// TRANSACTIONS ROUTES
// ----------------------------------------------------

// Purchase Orders Master
app.get('/api/purchase_orders', isAdmin, async (req, res) => {
  try {
    const po = await db.getPurchaseOrders();
    res.json(po);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.post('/api/purchase_orders', isAdmin, async (req, res) => {
  try {
    const po = await db.createPurchaseOrder(req.body);
    res.status(201).json(po);
  } catch (error) {
    if (error.message.includes('unique') || error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'PO number already exists.' });
    }
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.put('/api/purchase_orders/:id', isAdmin, async (req, res) => {
  try {
    const po = await db.updatePurchaseOrder(req.params.id, req.body);
    res.json(po);
  } catch (error) {
    if (error.message.includes('unique') || error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'PO number already exists.' });
    }
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.delete('/api/purchase_orders/:id', isAdmin, async (req, res) => {
  try {
    await db.deletePurchaseOrder(req.params.id);
    res.json({ success: true, message: 'Purchase Order deleted.' });
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// Purchases (Procurements)
app.get('/api/purchases', isAdmin, async (req, res) => {
  try {
    const list = await db.getPurchases();
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.post('/api/purchases', isAdmin, async (req, res) => {
  try {
    const { item_id, quantity, unit_price } = req.body;
    if (!item_id || !quantity || !unit_price) {
      return res.status(400).json({ error: 'Item, Quantity, and Unit Price are required.' });
    }
    const purchaseId = await db.createPurchase(req.body);
    res.status(201).json({ success: true, id: purchaseId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/purchases/:id', isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { item_id, quantity, unit_price } = req.body;
    if (!item_id || !quantity || !unit_price) {
      return res.status(400).json({ error: 'Item, Quantity, and Unit Price are required.' });
    }
    await db.updatePurchase(id, req.body);
    res.json({ success: true, message: 'Purchase updated.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/purchases/:id', isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await db.deletePurchase(id);
    res.json({ success: true, message: 'Purchase deleted.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Stock list
app.get('/api/stock', isAdmin, async (req, res) => {
  try {
    const list = await db.getStockList();
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// Distributions (Manual Issues)
app.get('/api/distributions', isAdmin, async (req, res) => {
  try {
    const list = await db.getDistributions();
    res.json(list);
  } catch (error) {
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.post('/api/distributions', isAdmin, async (req, res) => {
  try {
    const distId = await db.createDistribution(req.body);
    res.status(201).json({ success: true, id: distId });
  } catch (error) {
    if (error.message.includes('Insufficient stock')) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.put('/api/distributions/:id', isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await db.updateDistribution(id, req.body);
    res.json({ success: true, message: 'Distribution updated.' });
  } catch (error) {
    if (error.message.includes('Insufficient stock') || error.message.includes('not found')) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/distributions/:id', isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await db.deleteDistribution(id);
    res.json({ success: true, message: 'Distribution deleted.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ----------------------------------------------------
// TEACHER PORTAL & REQUESTS ROUTES
// ----------------------------------------------------

/**
 * GET /api/requests
 * Get requests list. Admin sees all requests. Teachers see only their own.
 */
app.get('/api/requests', isAuthenticated, async (req, res) => {
  try {
    const user = req.session.user;
    let list;
    if (user.role === 'admin') {
      list = await db.getRequests(); // Admin gets all
    } else {
      list = await db.getRequests(user.id); // Teacher gets only their own requests
    }
    res.json(list);
  } catch (error) {
    console.error('Error fetching requests:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.get('/api/requests/summary', isAdmin, async (req, res) => {
  try {
    const summary = await db.getRequestsSummary();
    res.json(summary);
  } catch (error) {
    console.error('Error fetching requests summary:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

/**
 * POST /api/requests
 * Submit a request (Teachers only)
 */
app.post('/api/requests', isAuthenticated, async (req, res) => {
  try {
    const user = req.session.user;
    if (user.role !== 'teacher') {
      return res.status(403).json({ error: 'Only teachers can log inventory requests.' });
    }

    const { item_id, quantity, class_name, request_date, required_date } = req.body;
    if (!item_id || !quantity || !class_name || !request_date || !required_date) {
      return res.status(400).json({ error: 'Item, Quantity, Class, Request Date, and Required Date are required.' });
    }

    const request = await db.createRequest({
      teacher_id: user.id,
      item_id,
      quantity,
      class_name,
      request_date,
      required_date
    });

    res.status(201).json(request);
  } catch (error) {
    console.error('Error creating request:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

/**
 * POST /api/requests/:id/issue
 * Approve and issue the item (Admin only)
 * This automatically decrements the Stock table and creates a Distribution ledger record
 */
app.post('/api/requests/:id/issue', isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await db.issueRequest(id);
    res.json({ success: true, message: 'Request approved and stock issued successfully.' });
  } catch (error) {
    console.error('Error issuing request:', error.message);
    if (error.message.includes('Insufficient stock') || error.message.includes('already been issued') || error.message.includes('not found')) {
      return res.status(400).json({ error: error.message });
    }
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.put('/api/requests/:id', isAuthenticated, async (req, res) => {
  try {
    const { id } = req.params;
    const { item_id, quantity, class_name, request_date, required_date } = req.body;
    if (!item_id || !quantity || !class_name || !request_date || !required_date) {
      return res.status(400).json({ error: 'Item, Quantity, Class, Request Date, and Required Date are required.' });
    }
    const requests = await db.getRequests();
    const request = requests.find(r => r.id === Number(id));
    if (!request) {
      return res.status(404).json({ error: 'Request not found.' });
    }
    if (req.session.user.role !== 'admin' && request.teacher_id !== req.session.user.id) {
      return res.status(403).json({ error: 'Unauthorized to edit this request.' });
    }

    const updated = await db.updateRequest(id, { item_id, quantity, class_name, request_date, required_date });
    res.json(updated);
  } catch (error) {
    console.error('Error updating request:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

app.delete('/api/requests/:id', isAuthenticated, async (req, res) => {
  try {
    const { id } = req.params;
    const requests = await db.getRequests();
    const request = requests.find(r => r.id === Number(id));
    if (!request) {
      return res.status(404).json({ error: 'Request not found.' });
    }
    if (req.session.user.role !== 'admin' && request.teacher_id !== req.session.user.id) {
      return res.status(403).json({ error: 'Unauthorized to delete this request.' });
    }

    await db.deleteRequest(id);
    res.json({ success: true, message: 'Request deleted.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Admin Dashboard stats
app.get('/api/dashboard', isAdmin, async (req, res) => {
  try {
    const stats = await db.getDashboardStats();
    res.json(stats);
  } catch (error) {
    console.error('Error fetching dashboard stats:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// Fallback to index.html for frontend SPA routing
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Initialize DB schema and start server
db.initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server is running at http://localhost:${PORT}`);
    });
  })
  .catch(err => {
    console.error('Failed to initialize database. Server shutting down.', err);
    process.exit(1);
  });
