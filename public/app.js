// ====================================================
// DEPLOYMENT CONFIGURATION (Netlify + Render)
// ====================================================
// Set your Render backend URL here once deployed.
const REMOTE_BACKEND_URL = "https://stockwise-backend-rq9e.onrender.com";

const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? ''
  : REMOTE_BACKEND_URL;

if (API_BASE) {
  const originalFetch = window.fetch;
  window.fetch = function (input, init) {
    if (typeof input === 'string' && input.startsWith('/api')) {
      input = API_BASE + input;
    }
    if (init) {
      init.credentials = 'include';
    } else {
      init = { credentials: 'include' };
    }
    return originalFetch(input, init);
  };
}

// Global app state caching
let state = {
  currentUser: null,
  items: [],
  procurements: [],
  distributions: [],
  dashboardStats: null,
  requests: [],
  // Masters cache
  groups: [],
  ledgers: [],
  units: [],
  sub_ledgers: [],
  unders: [],
  paymodes: [],
  users: [],
  purchase_orders: []
};

// Indian Rupee currency formatter
const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR'
});

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  initNavigation();
  initFormDates();
  checkAuthStatus();
});

/**
 * Single Page Navigation handler
 */
function initNavigation() {
  const menuItems = document.querySelectorAll('.menu-item');
  const sections = document.querySelectorAll('.view-section');
  const pageTitle = document.getElementById('page-title');

  menuItems.forEach(item => {
    item.addEventListener('click', () => {
      const targetSectionId = item.getAttribute('data-target');
      
      menuItems.forEach(m => m.classList.remove('active'));
      item.classList.add('active');
      
      sections.forEach(sec => sec.classList.remove('active'));
      const targetSec = document.getElementById(targetSectionId);
      if (targetSec) targetSec.classList.add('active');
      
      // Update heading text and refresh data on section nav
      switch(targetSectionId) {
        case 'dashboard-section':
          pageTitle.innerText = "Dashboard Overview";
          fetchDashboardStats();
          break;
        case 'item-master-section':
          pageTitle.innerText = "Item Master Setup";
          fetchItems();
          break;
        case 'group-master-section':
          pageTitle.innerText = "Group Setup Master";
          fetchMasterList('groups');
          break;
        case 'ledger-master-section':
          pageTitle.innerText = "Ledger Setup Master";
          fetchMasterList('ledgers');
          break;
        case 'unit-master-section':
          pageTitle.innerText = "Unit Setup Master";
          fetchMasterList('units');
          break;
        case 'subledger-master-section':
          pageTitle.innerText = "Sub-ledger Setup Master";
          fetchMasterList('sub_ledgers');
          break;
        case 'under-master-section':
          pageTitle.innerText = "Under Setup Master";
          fetchMasterList('unders');
          break;
        case 'paymode-master-section':
          pageTitle.innerText = "Paymode Setup Master";
          fetchMasterList('paymodes');
          break;
        case 'user-master-section':
          pageTitle.innerText = "User Account Setup";
          fetchUsers();
          break;
        case 'requests-master-section':
          pageTitle.innerText = "Teacher Requests Admin Portal";
          fetchRequests();
          fetchRequestsSummary();
          break;
        case 'po-transaction-section':
          pageTitle.innerText = "Purchase Orders Ledger";
          fetchPurchaseOrders();
          break;
        case 'purchase-transaction-section':
          pageTitle.innerText = "Purchase Procurement Entries";
          fetchProcurements();
          break;
        case 'issue-transaction-section':
          pageTitle.innerText = "Stock Issue Log Ledger";
          fetchDistributions();
          break;
        case 'stock-transaction-section':
          pageTitle.innerText = "Physical Stock Balances";
          fetchStockBalance();
          break;
        case 'teacher-portal-section':
          pageTitle.innerText = "Teacher Request Portal";
          fetchItems();
          fetchRequests();
          break;
      }
    });
  });
}

/**
 * Set today's date in form controls
 */
function initFormDates() {
  const today = new Date().toISOString().split('T')[0];
  const nextWeekDate = new Date();
  nextWeekDate.setDate(nextWeekDate.getDate() + 7);
  const nextWeekStr = nextWeekDate.toISOString().split('T')[0];
  
  const dateControls = ['purchase-date', 'po-date', 'distribution-date'];
  dateControls.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = today;
  });
  
  const reqDateEl = document.getElementById('request-date');
  if (reqDateEl) reqDateEl.value = nextWeekStr;
  const reqModalDateEl = document.getElementById('request-modal-date');
  if (reqModalDateEl) reqModalDateEl.value = nextWeekStr;
}

/**
 * Check if session cookie auth is active
 */
async function checkAuthStatus() {
  try {
    const res = await fetch('/api/auth/status');
    const data = await res.json();
    if (data.authenticated) {
      handleSuccessfulLogin(data.user);
    } else {
      showLoginScreen();
    }
  } catch (error) {
    showLoginScreen();
  }
}

/**
 * Trigger Login overlay
 */
function showLoginScreen() {
  document.getElementById('login-overlay').classList.add('active');
  document.getElementById('app-wrapper').classList.add('hidden');
}

/**
 * Setup layout based on user's authorized role
 */
function handleSuccessfulLogin(user) {
  state.currentUser = user;
  
  // Hide login card, show dashboard wrapper
  document.getElementById('login-overlay').classList.remove('active');
  document.getElementById('app-wrapper').classList.remove('hidden');

  // Fill user profile panel details
  document.getElementById('nav-user-name').innerText = user.name;
  document.getElementById('nav-user-role').innerText = user.role.toUpperCase();
  document.getElementById('nav-user-avatar').innerText = user.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();

  // Reset active navigation menu selections
  document.querySelectorAll('.menu-item').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.view-section').forEach(el => el.classList.remove('active'));

  // Toggle navigation panel sets
  if (user.role === 'admin') {
    document.getElementById('admin-nav-group').classList.remove('hidden');
    document.getElementById('teacher-nav-group').classList.add('hidden');
    
    // Set Dashboard active
    document.querySelector("[data-target='dashboard-section']").classList.add('active');
    document.getElementById('dashboard-section').classList.add('active');
    document.getElementById('page-title').innerText = "Dashboard Overview";
  } else {
    document.getElementById('admin-nav-group').classList.add('hidden');
    document.getElementById('teacher-nav-group').classList.remove('hidden');
    
    // Set Teacher Request active
    document.querySelector("[data-target='teacher-portal-section']").classList.add('active');
    document.getElementById('teacher-portal-section').classList.add('active');
    document.getElementById('page-title').innerText = "Teacher Request Portal";
  }

  // Clear password inputs
  document.getElementById('login-password').value = "";
  
  // Load data
  loadAllData();
}

/**
 * Handle Login Form Submit
 */
// Keep track of credentials temporarily for first login password reset
let firstLoginCredentials = null;

async function handleLogin(event) {
  event.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errorEl = document.getElementById('login-error');

  errorEl.classList.add('hidden');

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Login Failed");
    }

    if (data.mustChangePassword) {
      // Store credentials temporarily to perform reset
      firstLoginCredentials = { email, oldPassword: password };
      
      // Hide login form, show first login password reset form
      document.getElementById('login-form').classList.add('hidden');
      document.getElementById('first-login-reset-form').classList.remove('hidden');
      document.getElementById('reset-new-password').focus();
      return;
    }

    showToast(`Welcome back, ${data.user.name}!`, "success");
    handleSuccessfulLogin(data.user);
  } catch (error) {
    errorEl.innerText = `🚨 Login Failed: ${error.message}`;
    errorEl.classList.remove('hidden');
  }
}

function showForgotForm(event) {
  if (event) event.preventDefault();
  document.getElementById('login-form').classList.add('hidden');
  document.getElementById('first-login-reset-form').classList.add('hidden');
  document.getElementById('forgot-password-form').classList.remove('hidden');
  document.getElementById('forgot-password-error').classList.add('hidden');
  document.getElementById('forgot-email').focus();
}

function showLoginForm(event) {
  if (event) event.preventDefault();
  document.getElementById('forgot-password-form').classList.add('hidden');
  document.getElementById('first-login-reset-form').classList.add('hidden');
  document.getElementById('login-form').classList.remove('hidden');
  document.getElementById('login-error').classList.add('hidden');
}

async function handleFirstLoginReset(event) {
  event.preventDefault();
  const newPassword = document.getElementById('reset-new-password').value;
  const confirmPassword = document.getElementById('reset-confirm-password').value;
  const errorEl = document.getElementById('first-login-reset-error');

  errorEl.classList.add('hidden');

  if (newPassword.length < 6) {
    errorEl.innerText = "🚨 Password must be at least 6 characters long.";
    errorEl.classList.remove('hidden');
    return;
  }

  if (newPassword !== confirmPassword) {
    errorEl.innerText = "🚨 Passwords do not match.";
    errorEl.classList.remove('hidden');
    return;
  }

  if (!firstLoginCredentials) {
    errorEl.innerText = "🚨 Session expired. Please return to login.";
    errorEl.classList.remove('hidden');
    return;
  }

  try {
    const res = await fetch('/api/auth/reset-first-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: firstLoginCredentials.email,
        oldPassword: firstLoginCredentials.oldPassword,
        newPassword
      })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to reset password.");
    }

    showToast(`Password updated successfully! Welcome, ${data.user.name}!`, "success");
    
    // Clear forms and proceed
    document.getElementById('first-login-reset-form').reset();
    document.getElementById('first-login-reset-form').classList.add('hidden');
    document.getElementById('login-form').classList.remove('hidden');
    firstLoginCredentials = null;

    handleSuccessfulLogin(data.user);
  } catch (error) {
    errorEl.innerText = `🚨 Error: ${error.message}`;
    errorEl.classList.remove('hidden');
  }
}

async function handleForgotPasswordReset(event) {
  event.preventDefault();
  const email = document.getElementById('forgot-email').value.trim();
  const uniqueCode = document.getElementById('forgot-code').value.trim();
  const newPassword = document.getElementById('forgot-new-password').value;
  const errorEl = document.getElementById('forgot-password-error');

  errorEl.classList.add('hidden');

  if (newPassword.length < 6) {
    errorEl.innerText = "🚨 Password must be at least 6 characters long.";
    errorEl.classList.remove('hidden');
    return;
  }

  try {
    const res = await fetch('/api/auth/reset-forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, uniqueCode, newPassword })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to reset password.");
    }

    showToast("Password reset successfully! You can now log in.", "success");
    document.getElementById('forgot-password-form').reset();
    showLoginForm();
  } catch (error) {
    errorEl.innerText = `🚨 Error: ${error.message}`;
    errorEl.classList.remove('hidden');
  }
}

/**
 * Handle Logout Button
 */
async function handleLogout() {
  try {
    const res = await fetch('/api/auth/logout', { method: 'POST' });
    if (res.ok) {
      showToast("Logged out successfully.", "success");
      state.currentUser = null;
      showLoginScreen();
    }
  } catch (error) {
    showToast("Error logging out", "error");
  }
}

/**
 * Load all databases records depending on active role permissions
 */
async function loadAllData() {
  if (!state.currentUser) return;

  try {
    if (state.currentUser.role === 'admin') {
      await Promise.all([
        fetchDashboardStats(),
        fetchItems(),
        fetchProcurements(),
        fetchDistributions(),
        fetchStockBalance(),
        fetchRequests(),
        fetchRequestsSummary(),
        // Setup masters
        fetchMasterList('groups'),
        fetchMasterList('ledgers'),
        fetchMasterList('units'),
        fetchMasterList('sub_ledgers'),
        fetchMasterList('unders'),
        fetchMasterList('paymodes'),
        fetchPurchaseOrders(),
        fetchUsers()
      ]);
    } else {
      // Teachers only require Items, and their own Requests lists
      await Promise.all([
        fetchItems(),
        fetchRequests()
      ]);
    }
    
    // Bind options in dropdown forms
    populateFormDropdowns();
  } catch (e) {
    console.error("Error loading school inventory details:", e);
    showToast("Database fetch error. Please reload.", "error");
  }
}

// ----------------------------------------------------
// DATABASE API ACTIONS
// ----------------------------------------------------
async function fetchDashboardStats() {
  const res = await fetch('/api/dashboard');
  if (res.ok) {
    const stats = await res.json();
    state.dashboardStats = stats;
    renderDashboard(stats);
  }
}

async function fetchItems() {
  const res = await fetch('/api/items');
  if (res.ok) {
    const items = await res.json();
    state.items = items;
    renderItemsTable(items);
  }
}

async function fetchProcurements() {
  const res = await fetch('/api/purchases');
  if (res.ok) {
    const purchases = await res.json();
    state.procurements = purchases;
    renderPurchasesTable(purchases);
  }
}

async function fetchDistributions() {
  const res = await fetch('/api/distributions');
  if (res.ok) {
    const dist = await res.json();
    state.distributions = dist;
    renderIssuesTable(dist);
  }
}

async function fetchStockBalance() {
  const res = await fetch('/api/stock');
  if (res.ok) {
    const list = await res.json();
    renderStockTable(list);
  }
}

async function fetchRequests() {
  const res = await fetch('/api/requests');
  if (res.ok) {
    const list = await res.json();
    state.requests = list;
    
    if (state.currentUser.role === 'teacher') {
      renderTeacherRequests(list);
    } else {
      renderRequestsMasterTable(list);
    }
  }
}

async function fetchRequestsSummary() {
  const res = await fetch('/api/requests/summary');
  if (res.ok) {
    const summary = await res.json();
    renderRequestsSummaryTable(summary);
  }
}

async function fetchMasterList(table) {
  const res = await fetch(`/api/masters/${table}`);
  if (res.ok) {
    const data = await res.json();
    state[table] = data;
    renderGenericMasterTable(table, data);
  }
}

async function fetchPurchaseOrders() {
  const res = await fetch('/api/purchase_orders');
  if (res.ok) {
    const data = await res.json();
    state.purchase_orders = data;
    renderPOTable(data);
  }
}

async function fetchUsers() {
  const res = await fetch('/api/users');
  if (res.ok) {
    const data = await res.json();
    state.users = data;
    renderUsersTable(data);
  }
}

// ----------------------------------------------------
// FORM BINDINGS & SELECT POPULATION
// ----------------------------------------------------
function populateFormDropdowns() {
  // Populate groups dropdown in Item modal
  populateSelect('item-group', state.groups, 'id', 'name', 'None');
  // Populate units dropdown in Item modal
  populateSelect('item-unit', state.units, 'id', 'name', 'None');

  // Populate purchase modal selectors
  populateSelect('purchase-po', state.purchase_orders, 'id', 'po_number', 'Direct Purchase (No PO)');
  populateSelect('purchase-item', state.items, 'item_id', 'name');
  populateSelect('purchase-paymode', state.paymodes, 'id', 'name', 'None');
  populateSelect('purchase-ledger', state.ledgers, 'id', 'name', 'None');

  // Populate issue modal selectors
  populateSelect('distribution-item', state.items, 'item_id', 'name');

  // Populate teacher request portal items selector
  populateSelect('request-item', state.items, 'item_id', 'name');

  // Populate request edit modal items selector
  populateSelect('request-modal-item', state.items, 'item_id', 'name');
}

function populateSelect(id, list, valueField, textField, defaultLabel = null) {
  const select = document.getElementById(id);
  if (!select) return;

  select.innerHTML = "";
  if (defaultLabel) {
    const defOpt = document.createElement('option');
    defOpt.value = "";
    defOpt.innerText = defaultLabel;
    select.appendChild(defOpt);
  } else {
    const defOpt = document.createElement('option');
    defOpt.value = "";
    defOpt.disabled = true;
    defOpt.selected = true;
    defOpt.innerText = "Select item...";
    select.appendChild(defOpt);
  }

  list.forEach(item => {
    const opt = document.createElement('option');
    opt.value = item[valueField];
    opt.innerText = item[textField] + (id === 'distribution-item' || id === 'request-item' || id === 'request-modal-item' ? ` (Qty: ${item.remaining_stock})` : "");
    select.appendChild(opt);
  });
}

// ----------------------------------------------------
// UI RENDERING ROUTINES
// ----------------------------------------------------

/**
 * Render Admin Dashboard
 */
function renderDashboard(stats) {
  document.getElementById('stat-total-items').innerText = stats.totalItems;
  document.getElementById('stat-low-stock').innerText = stats.lowStockItems;
  document.getElementById('stat-total-cost').innerText = inrFormatter.format(stats.totalProcuredCost);
  document.getElementById('stat-pending-requests').innerText = stats.pendingRequestsCount;

  // Active status wraps
  const lowStockCard = document.getElementById('stat-low-stock-wrapper');
  if (stats.lowStockItems > 0) lowStockCard.classList.add('active-alert');
  else lowStockCard.classList.remove('active-alert');

  const reqCard = document.getElementById('stat-requests-wrapper');
  if (stats.pendingRequestsCount > 0) reqCard.classList.add('active-alert');
  else reqCard.classList.remove('active-alert');

  // Pending Requests Approval List table
  const tbody = document.getElementById('dashboard-requests-body');
  tbody.innerHTML = "";

  if (stats.pendingRequests.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center" style="color: var(--text-muted); padding: 24px;">No pending teacher requests.</td></tr>`;
  } else {
    stats.pendingRequests.forEach(req => {
      const formattedDate = new Date(req.request_date).toLocaleDateString(undefined, {
        month: 'short', day: 'numeric', year: 'numeric'
      });
      const formattedReqDate = req.required_date ? new Date(req.required_date).toLocaleDateString(undefined, {
        month: 'short', day: 'numeric', year: 'numeric'
      }) : 'N/A';
      const row = document.createElement('tr');
      row.innerHTML = `
        <td style="color: var(--text-secondary);">${formattedDate}</td>
        <td style="color: var(--text-secondary); font-weight: 500;">${formattedReqDate}</td>
        <td style="font-weight: 600;">${req.teacher_name}</td>
        <td style="font-weight: 500; color: var(--color-purple);">${req.class || ''}</td>
        <td>ID: ${req.item_id} - <strong>${req.item_name}</strong></td>
        <td class="text-right" style="font-weight: 600; color: var(--color-purple);">${req.quantity}</td>
        <td class="text-center">
          <button class="btn btn-success btn-sm" onclick="handleIssueRequest(${req.id}, '${req.item_name.replace(/'/g, "\\'")}', ${req.quantity})">
            Issue Stock
          </button>
        </td>
      `;
      tbody.appendChild(row);
    });
  }
}

/**
 * Render Chart comparison
 */
/**
 * Render Items Master
 */
function renderItemsTable(items) {
  const tbody = document.getElementById('item-table-body');
  if (!tbody) return;
  tbody.innerHTML = "";

  if (items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="text-center" style="color: var(--text-muted); padding: 32px;">No catalog items configured.</td></tr>`;
    return;
  }

  items.forEach(item => {
    const isLow = item.remaining_stock <= item.low_stock_threshold;
    const badge = isLow
      ? `<span class="badge badge-danger">Low Stock</span>`
      : `<span class="badge badge-success">Healthy</span>`;

    const row = document.createElement('tr');
    row.innerHTML = `
      <td class="td-sku">${item.item_id}</td>
      <td style="font-weight:600;">${item.name}</td>
      <td>${item.group_name || '-'}</td>
      <td>${item.unit_name || '-'}</td>
      <td class="text-right">${item.total_procured}</td>
      <td class="text-right">${item.total_issued}</td>
      <td class="text-right ${isLow ? 'text-red font-bold' : ''}" style="font-weight: 600;">${item.remaining_stock}</td>
      <td class="text-center">${item.low_stock_threshold}</td>
      <td class="text-center" style="white-space: nowrap;">
        <button class="btn btn-secondary btn-sm" onclick="handleEditItemClick(${item.item_id})" style="padding: 4px 8px; margin-right: 4px;" title="Edit Item">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
        <button class="btn-delete" onclick="handleDeleteItem(${item.item_id}, '${item.name.replace(/'/g, "\\'")}')" title="Delete Item">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </td>
    `;
    tbody.appendChild(row);
  });
}

/**
 * Render Generic Masters list tables
 */
function renderGenericMasterTable(table, data) {
  const tbody = document.getElementById(`${table}-table-body`);
  if (!tbody) return;
  tbody.innerHTML = "";

  if (data.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" class="text-center" style="color: var(--text-muted); padding: 16px;">No entries loaded.</td></tr>`;
    return;
  }

  data.forEach(item => {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td style="color: var(--text-muted); width: 80px;">#${item.id}</td>
      <td style="font-weight: 600;">${item.name}</td>
      <td class="text-center" style="white-space: nowrap; width: 120px;">
        <button class="btn btn-secondary btn-sm" onclick="handleEditMasterClick('${table}', ${item.id}, '${item.name.replace(/'/g, "\\'")}')" style="padding: 4px 8px; margin-right: 4px;" title="Edit Entry">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
        <button class="btn-delete" onclick="handleDeleteMaster('${table}', ${item.id}, '${item.name.replace(/'/g, "\\'")}')" title="Delete Entry">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </td>
    `;
    tbody.appendChild(row);
  });
}

/**
 * Render Users List
 */
function renderUsersTable(users) {
  const tbody = document.getElementById('users-table-body');
  if (!tbody) return;
  tbody.innerHTML = "";

  users.forEach(u => {
    const formattedDate = new Date(u.created_at).toLocaleDateString();
    const row = document.createElement('tr');
    row.innerHTML = `
      <td style="font-weight: 600;">${u.name}</td>
      <td>${u.email}</td>
      <td><span class="badge ${u.role === 'admin' ? 'badge-danger' : 'badge-purple'}">${u.role}</span></td>
      <td style="font-weight: 600; color: var(--color-purple);">${u.unique_code || '-'}</td>
      <td style="color: var(--text-secondary);">${formattedDate}</td>
      <td class="text-center" style="white-space: nowrap; width: 120px;">
        <button class="btn btn-secondary btn-sm" onclick="handleEditUserClick(${u.id})" style="padding: 4px 8px; margin-right: 4px;" title="Edit User">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
        <button class="btn-delete" onclick="handleDeleteUser(${u.id}, '${u.name.replace(/'/g, "\\'")}')" title="Delete User">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </td>
    `;
    tbody.appendChild(row);
  });
}

async function handleExcelImport(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async function(e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet);

      if (jsonData.length === 0) {
        showToast("Excel file is empty or has invalid data.", "error");
        return;
      }

      // Map headers case-insensitively
      const parsedUsers = jsonData.map(row => {
        let name = "";
        let email = "";
        for (const key of Object.keys(row)) {
          const lowerKey = key.toLowerCase().trim();
          if (lowerKey === 'name' || lowerKey === 'fullname' || lowerKey === 'full name') {
            name = row[key];
          }
          if (lowerKey === 'email' || lowerKey === 'mail' || lowerKey === 'email address' || lowerKey === 'emailid' || lowerKey === 'email id') {
            email = row[key];
          }
        }
        return {
          name: name ? name.toString().trim() : "",
          email: email ? email.toString().trim() : ""
        };
      }).filter(u => u.name && u.email);

      if (parsedUsers.length === 0) {
        showToast("Could not find required columns ('Name' and 'Email') in the file.", "error");
        return;
      }

      const res = await fetch('/api/users/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ users: parsedUsers })
      });

      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.error || "Failed to import users.");
      }

      showToast(`Successfully imported ${result.count} users! (Skipped duplicates: ${result.skipped})`, "success");
      event.target.value = "";
      fetchUsers();
    } catch (err) {
      console.error(err);
      showToast(err.message || "Error reading Excel file.", "error");
      event.target.value = "";
    }
  };
  reader.readAsArrayBuffer(file);
}

/**
 * Render Purchase Orders Master
 */
function renderPOTable(pos) {
  const tbody = document.getElementById('po-table-body');
  if (!tbody) return;
  tbody.innerHTML = "";

  pos.forEach(po => {
    const formattedDate = new Date(po.po_date).toLocaleDateString();
    const row = document.createElement('tr');
    row.innerHTML = `
      <td class="td-sku">${po.po_number}</td>
      <td>${formattedDate}</td>
      <td class="td-notes" title="${po.notes || ''}">${po.notes || '-'}</td>
      <td class="text-center" style="white-space: nowrap; width: 120px;">
        <button class="btn btn-secondary btn-sm" onclick="handleEditPOClick(${po.id})" style="padding: 4px 8px; margin-right: 4px;" title="Edit PO">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
        <button class="btn-delete" onclick="handleDeletePO(${po.id}, '${po.po_number}')" title="Delete PO">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </td>
    `;
    tbody.appendChild(row);
  });
}

/**
 * Render Purchase Ledgers
 */
function renderPurchasesTable(purchases) {
  const tbody = document.getElementById('purchase-table-body');
  if (!tbody) return;
  tbody.innerHTML = "";

  purchases.forEach(p => {
    const formattedDate = new Date(p.purchase_date).toLocaleDateString();
    const row = document.createElement('tr');
    row.innerHTML = `
      <td style="color: var(--text-secondary);">${formattedDate}</td>
      <td style="font-weight:600; color:var(--text-muted);">${p.po_number || 'Direct'}</td>
      <td class="td-sku">${p.item_id}</td>
      <td style="font-weight:600;">${p.item_name}</td>
      <td class="text-right" style="font-weight:600;">${p.quantity}</td>
      <td class="text-right">${inrFormatter.format(p.unit_price)}</td>
      <td class="text-right" style="color: var(--color-success); font-weight: 600;">${inrFormatter.format(p.total_cost)}</td>
      <td>${p.paymode_name || '-'}</td>
      <td>${p.ledger_name || '-'}</td>
      <td class="text-center" style="white-space: nowrap; width: 120px;">
        <button class="btn btn-secondary btn-sm" onclick="handleEditPurchaseClick(${p.id})" style="padding: 4px 8px; margin-right: 4px;" title="Edit Purchase">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
        <button class="btn-delete" onclick="handleDeletePurchase(${p.id})" title="Delete Purchase">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </td>
    `;
    tbody.appendChild(row);
  });
}

/**
 * Render Issues table
 */
function renderIssuesTable(distributions) {
  const tbody = document.getElementById('issue-table-body');
  if (!tbody) return;
  tbody.innerHTML = "";

  distributions.forEach(d => {
    const formattedDate = new Date(d.issue_date).toLocaleDateString();
    const row = document.createElement('tr');
    row.innerHTML = `
      <td style="color: var(--text-secondary);">${formattedDate}</td>
      <td class="td-sku">${d.item_id}</td>
      <td style="font-weight:500;">${d.item_name}</td>
      <td style="font-weight:600; color: #cbd5e1;">${d.recipient_name}</td>
      <td class="text-right" style="color: var(--color-purple); font-weight: 600;">${d.quantity}</td>
      <td class="td-notes" title="${d.notes || ''}">${d.notes || '-'}</td>
      <td class="text-center" style="white-space: nowrap; width: 120px;">
        <button class="btn btn-secondary btn-sm" onclick="handleEditDistributionClick(${d.id})" style="padding: 4px 8px; margin-right: 4px;" title="Edit Issue">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
        <button class="btn-delete" onclick="handleDeleteDistribution(${d.id})" title="Delete Issue">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </td>
    `;
    tbody.appendChild(row);
  });
}

/**
 * Render Stock table
 */
function renderStockTable(list) {
  const tbody = document.getElementById('stock-table-body');
  if (!tbody) return;
  tbody.innerHTML = "";

  list.forEach(s => {
    const isLow = s.quantity <= s.low_stock_threshold;
    const badge = isLow
      ? `<span class="badge badge-danger">Low Stock</span>`
      : `<span class="badge badge-success">Healthy</span>`;

    const row = document.createElement('tr');
    row.innerHTML = `
      <td class="td-sku">${s.item_id}</td>
      <td style="font-weight:600;">${s.item_name}</td>
      <td>${s.group_name || '-'}</td>
      <td>${s.unit_name || '-'}</td>
      <td class="text-right ${isLow ? 'text-red font-bold' : ''}" style="font-weight: 600;">${s.quantity}</td>
      <td class="text-center">${s.low_stock_threshold}</td>
      <td class="text-center">${badge}</td>
    `;
    tbody.appendChild(row);
  });
}

/**
 * Render Teacher's Request Panel tables
 */
function renderTeacherRequests(requests) {
  const tbody = document.getElementById('teacher-requests-body');
  if (!tbody) return;
  tbody.innerHTML = "";

  if (requests.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center" style="color: var(--text-muted); padding: 24px;">No requests submitted yet.</td></tr>`;
    return;
  }

  requests.forEach(r => {
    const formattedDate = new Date(r.request_date).toLocaleDateString();
    const formattedReqDate = r.required_date ? new Date(r.required_date).toLocaleDateString() : 'N/A';
    
    let statusText = "Pending";
    let statusClass = "badge-warning";
    if (r.status === 1) {
      statusText = "Issued";
      statusClass = "badge-success";
    }

    const row = document.createElement('tr');
    row.innerHTML = `
      <td style="color: var(--text-secondary);">${formattedDate}</td>
      <td style="color: var(--text-secondary); font-weight: 500;">${formattedReqDate}</td>
      <td style="font-weight: 500; color: var(--color-purple);">${r.class || ''}</td>
      <td style="font-weight: 600;">${r.item_name}</td>
      <td class="text-right" style="font-weight: 600; color: var(--color-purple);">${r.quantity}</td>
      <td class="text-center"><span class="badge ${statusClass}">${statusText}</span></td>
    `;
    tbody.appendChild(row);
  });
}

/**
 * Render Requests summary grid (Admin Requests Tab)
 */
function renderRequestsSummaryTable(summary) {
  const tbody = document.getElementById('requests-summary-table-body');
  if (!tbody) return;
  tbody.innerHTML = "";

  if (summary.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center" style="color: var(--text-muted); padding: 24px;">No teacher requests logged.</td></tr>`;
    return;
  }

  summary.forEach(s => {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td class="td-sku">${s.item_id}</td>
      <td style="font-weight: 600;">${s.item_name}</td>
      <td class="text-right" style="font-weight: 600; color: var(--color-purple);">${s.total_requested}</td>
      <td class="text-right">${s.available_stock}</td>
      <td class="text-right ${s.net_needed > 0 ? 'text-red font-bold' : ''}" style="font-weight: 600;">${s.net_needed}</td>
    `;
    tbody.appendChild(row);
  });
}

/**
 * Render Detailed Requests Table for Admin Portal view
 */
function renderRequestsMasterTable(requests) {
  const tbody = document.getElementById('requests-master-table-body');
  if (!tbody) return;
  tbody.innerHTML = "";

  // Only display pending requests (where status is 0)
  const pendingRequests = requests.filter(r => r.status !== 1);

  if (pendingRequests.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="text-center" style="color: var(--text-muted); padding: 24px;">No pending teacher requests.</td></tr>`;
    return;
  }

  pendingRequests.forEach(r => {
    const formattedReqDate = new Date(r.request_date).toLocaleDateString();
    const formattedRequiredDate = r.required_date ? new Date(r.required_date).toLocaleDateString() : 'N/A';
    
    let statusText = "Pending";
    let statusClass = "badge-warning";
    let actionBtn = `<button class="btn btn-success btn-sm" onclick="handleIssueRequest(${r.id}, '${r.item_name.replace(/'/g, "\\'")}', ${r.quantity})" style="margin-right: 4px;">Issue</button>`;

    const row = document.createElement('tr');
    row.innerHTML = `
      <td style="color: var(--text-muted);">#${r.id}</td>
      <td style="color: var(--text-secondary);">${formattedReqDate}</td>
      <td style="color: var(--text-secondary); font-weight: 500;">${formattedRequiredDate}</td>
      <td style="font-weight: 600;">${r.teacher_name}</td>
      <td style="font-weight: 500; color: var(--color-purple);">${r.class || ''}</td>
      <td>ID: ${r.item_id} - <strong>${r.item_name}</strong></td>
      <td class="text-right" style="font-weight: 600; color: var(--color-purple);">${r.quantity}</td>
      <td class="text-center"><span class="badge ${statusClass}">${statusText}</span></td>
      <td class="text-center" style="white-space: nowrap;">
        ${actionBtn}
        <button class="btn btn-secondary btn-sm" onclick="handleEditRequestClick(${r.id})" style="padding: 4px 8px; margin-right: 4px;" title="Edit Request">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
        <button class="btn-delete" onclick="handleDeleteRequest(${r.id})" title="Delete Request">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </td>
    `;
    tbody.appendChild(row);
  });
}

// ----------------------------------------------------
// ACTION FORM HANDLERS & MODAL TRIGGERS
// ----------------------------------------------------

// Modal open/close helpers
function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.add('open');

  // Trigger sub-hints on open
  if (id === 'distribution-modal') updateAvailableStockHint();
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.classList.remove('open');
    const form = modal.querySelector('form');
    if (form) form.reset();
    
    // Clear validation error containers
    const errEl = modal.querySelector('.modal-alert-error');
    if (errEl) errEl.classList.add('hidden');
    const hintEl = modal.querySelector('.available-stock-hint');
    if (hintEl) hintEl.innerText = "";

    // Reset modals editing states & titles
    if (id === 'item-modal') {
      document.getElementById('item-id-hidden').value = "";
      modal.querySelector('.modal-header h2').innerText = "Add Inventory Item";
    } else if (id === 'generic-master-modal') {
      document.getElementById('generic-id-hidden').value = "";
      document.getElementById('generic-table-name').value = "";
      modal.querySelector('.modal-header h2').innerText = "Add Master Entry";
    } else if (id === 'user-modal') {
      document.getElementById('user-id-hidden').value = "";
      modal.querySelector('.modal-header h2').innerText = "Add User Account";
      // Password is optional (defaults to teacher123)
    } else if (id === 'po-modal') {
      document.getElementById('po-id-hidden').value = "";
      modal.querySelector('.modal-header h2').innerText = "Add Purchase Order";
    } else if (id === 'purchase-modal') {
      document.getElementById('purchase-id-hidden').value = "";
      modal.querySelector('.modal-header h2').innerText = "Add Purchase Transaction";
    } else if (id === 'distribution-modal') {
      document.getElementById('distribution-id-hidden').value = "";
      modal.querySelector('.modal-header h2').innerText = "Log Stock Issue";
    } else if (id === 'request-modal') {
      document.getElementById('request-id-hidden').value = "";
      modal.querySelector('.modal-header h2').innerText = "Edit Request";
    }

    initFormDates();
  }
}

// Open Generic Master Setup modal
function openMasterModal(table, label) {
  document.getElementById('generic-table-name').value = table;
  document.getElementById('generic-id-hidden').value = "";
  document.getElementById('generic-modal-title').innerText = `Add New ${label}`;
  document.getElementById('generic-label-name').innerText = `${label} Name *`;
  document.getElementById('generic-entry-name').placeholder = `Enter ${label.toLowerCase()} name`;
  openModal('generic-master-modal');
}

/**
 * Handle Item Edit Click (Populates Modal and Switches title)
 */
function handleEditItemClick(id) {
  const item = state.items.find(i => i.item_id === id);
  if (!item) return;

  document.getElementById('item-id-hidden').value = id;

  // Pre-populate fields
  document.getElementById('item-name').value = item.name;
  document.getElementById('item-desc').value = item.description || "";
  document.getElementById('item-threshold').value = item.low_stock_threshold;
  
  // Set group & unit selectors by name mapping
  const groupObj = state.groups.find(g => g.name === item.group_name);
  document.getElementById('item-group').value = groupObj ? groupObj.id : "";

  const unitObj = state.units.find(u => u.name === item.unit_name);
  document.getElementById('item-unit').value = unitObj ? unitObj.id : "";

  // Switch modal title to Edit
  const modal = document.getElementById('item-modal');
  modal.querySelector('.modal-header h2').innerText = "Edit Inventory Item";

  openModal('item-modal');
}

/**
 * Handle Item Creation or Update Submit
 */
async function handleItemSubmit(event) {
  event.preventDefault();
  const id = document.getElementById('item-id-hidden').value;
  const name = document.getElementById('item-name').value.trim();
  const group_id = document.getElementById('item-group').value ? Number(document.getElementById('item-group').value) : null;
  const unit_id = document.getElementById('item-unit').value ? Number(document.getElementById('item-unit').value) : null;
  const description = document.getElementById('item-desc').value.trim();
  const low_stock_threshold = Number(document.getElementById('item-threshold').value);

  const url = id ? `/api/items/${id}` : '/api/items';
  const method = id ? 'PUT' : 'POST';

  try {
    const res = await fetch(url, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, group_id, unit_id, description, low_stock_threshold })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to save item.");

    showToast(id ? `Item "${name}" updated successfully!` : `Item "${name}" created successfully!`, "success");
    closeModal('item-modal');
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

/**
 * Handle Item Deletion
 */
async function handleDeleteItem(id, name) {
  const confirmMsg = `Are you sure you want to delete "${name}"?\n\nThis will permanently delete this item and ALL its associated purchase ledgers, stocks, distributions, and teacher requests!`;
  if (!confirm(confirmMsg)) return;

  try {
    const res = await fetch(`/api/items/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.error || "Failed to delete item.");
    }
    showToast(`Item "${name}" deleted.`, "success");
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

/**
 * Handle Generic Masters form submit
 */
async function handleGenericMasterSubmit(event) {
  event.preventDefault();
  const table = document.getElementById('generic-table-name').value;
  const id = document.getElementById('generic-id-hidden').value;
  const name = document.getElementById('generic-entry-name').value.trim();

  const url = id ? `/api/masters/${table}/${id}` : `/api/masters/${table}`;
  const method = id ? 'PUT' : 'POST';

  try {
    const res = await fetch(url, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to save entry");

    showToast("Master entry saved successfully!", "success");
    closeModal('generic-master-modal');
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

/**
 * Handle user creation or update submit
 */
async function handleUserSubmit(event) {
  event.preventDefault();
  const id = document.getElementById('user-id-hidden').value;
  const name = document.getElementById('user-name').value.trim();
  const email = document.getElementById('user-email').value.trim();
  const password = document.getElementById('user-password').value;
  const role = document.getElementById('user-role').value;

  const url = id ? `/api/users/${id}` : '/api/users';
  const method = id ? 'PUT' : 'POST';

  try {
    const payload = { name, email, role };
    if (password || !id) {
      payload.password = password;
    } else {
      // If editing and password is empty, reuse the old password
      const oldUser = state.users.find(u => u.id === Number(id));
      if (oldUser) payload.password = oldUser.password || 'teacher123';
    }

    const res = await fetch(url, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to save user.");

    showToast(id ? `User account for ${name} updated!` : `User account created for ${name}!`, "success");
    closeModal('user-modal');
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}
/**
 * Handle PO submit (Create/Update)
 */
async function handlePOSubmit(event) {
  event.preventDefault();
  const id = document.getElementById('po-id-hidden').value;
  const po_number = document.getElementById('po-number').value.trim();
  const po_date = document.getElementById('po-date').value;
  const notes = document.getElementById('po-notes').value.trim();

  const url = id ? `/api/purchase_orders/${id}` : '/api/purchase_orders';
  const method = id ? 'PUT' : 'POST';

  try {
    const res = await fetch(url, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ po_number, po_date, notes })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to save PO.");

    showToast(id ? `Purchase order "${po_number}" updated!` : `Purchase order "${po_number}" saved!`, "success");
    closeModal('po-modal');
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

/**
 * Handle Purchase ledger submit (Create/Update)
 */
async function handlePurchaseSubmit(event) {
  event.preventDefault();
  const id = document.getElementById('purchase-id-hidden').value;
  const purchase_order_id = document.getElementById('purchase-po').value ? Number(document.getElementById('purchase-po').value) : null;
  const item_id = Number(document.getElementById('purchase-item').value);
  const quantity = Number(document.getElementById('purchase-qty').value);
  const unit_price = parseFloat(document.getElementById('purchase-price').value);
  const purchase_date = document.getElementById('purchase-date').value;
  const paymode_id = document.getElementById('purchase-paymode').value ? Number(document.getElementById('purchase-paymode').value) : null;
  const ledger_id = document.getElementById('purchase-ledger').value ? Number(document.getElementById('purchase-ledger').value) : null;

  const url = id ? `/api/purchases/${id}` : '/api/purchases';
  const method = id ? 'PUT' : 'POST';

  try {
    const res = await fetch(url, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purchase_order_id, item_id, quantity, unit_price, purchase_date, paymode_id, ledger_id })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to log purchase.");

    showToast(id ? "Purchase transaction updated!" : "Procurement logged and Stock incremented!", "success");
    closeModal('purchase-modal');
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

/**
 * Update stock hints on direct issue modals
 */
function updateAvailableStockHint() {
  const select = document.getElementById('distribution-item');
  const hintEl = document.getElementById('available-stock-hint');
  
  if (!select.value) {
    hintEl.innerText = "";
    return;
  }

  const itemId = Number(select.value);
  const item = state.items.find(i => i.item_id === itemId);

  if (item) {
    const stock = item.remaining_stock;
    const threshold = item.low_stock_threshold;

    hintEl.className = "available-stock-hint";
    if (stock === 0) {
      hintEl.classList.add('hint-none');
      hintEl.innerText = "🚨 NO STOCK AVAILABLE (0 units in store)";
    } else if (stock <= threshold) {
      hintEl.classList.add('hint-low');
      hintEl.innerText = `⚠️ Low stock warning: Only ${stock} units available (Threshold is ${threshold})`;
    } else {
      hintEl.classList.add('hint-normal');
      hintEl.innerText = `✓ Stock available: ${stock} units in store`;
    }
  }
}

/**
 * Handle direct issue submit (Create/Update)
 */
async function handleDistributionSubmit(event) {
  event.preventDefault();
  const id = document.getElementById('distribution-id-hidden').value;
  const item_id = Number(document.getElementById('distribution-item').value);
  const recipient_name = document.getElementById('distribution-recipient').value.trim();
  const quantity = Number(document.getElementById('distribution-qty').value);
  const issue_date = document.getElementById('distribution-date').value;
  const notes = document.getElementById('distribution-notes').value.trim();
  const errorEl = document.getElementById('modal-validation-error');

  const selectedItem = state.items.find(i => i.item_id === item_id);
  // Only validate stock availability on creation, or if updated quantity is greater than original quantity + stock
  let currentAllowedQty = selectedItem ? selectedItem.remaining_stock : 0;
  if (id) {
    const oldDist = state.distributions.find(d => d.id === Number(id));
    if (oldDist && oldDist.item_id === item_id) {
      currentAllowedQty += oldDist.quantity;
    }
  }

  if (currentAllowedQty < quantity) {
    errorEl.innerText = `🚨 Stock Limit Exceeded! Current allowed quantity is ${currentAllowedQty} units. You cannot issue ${quantity} units.`;
    errorEl.classList.remove('hidden');
    return;
  }

  const url = id ? `/api/distributions/${id}` : '/api/distributions';
  const method = id ? 'PUT' : 'POST';

  try {
    const res = await fetch(url, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_id, recipient_name, quantity, issue_date, notes })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to log distribution");

    showToast(id ? "Stock issue entry updated!" : "Stock issued and quantity decremented!", "success");
    closeModal('distribution-modal');
    loadAllData();
  } catch (error) {
    errorEl.innerText = `🚨 Server Validation Rejected: ${error.message}`;
    errorEl.classList.remove('hidden');
    showToast("Issue failed: Insufficient Stock", "error");
  }
}

/**
 * Update stock hints on teacher request select
 */
function updateRequestStockHint() {
  const select = document.getElementById('request-item');
  const hintEl = document.getElementById('request-stock-hint');
  
  if (!select.value) {
    hintEl.innerText = "";
    return;
  }

  const itemId = Number(select.value);
  const item = state.items.find(i => i.item_id === itemId);

  if (item) {
    const stock = item.remaining_stock;
    hintEl.className = "available-stock-hint";
    if (stock === 0) {
      hintEl.classList.add('hint-low');
      hintEl.innerText = "⚠️ Currently out of stock. You can still submit; approval depends on procurement.";
    } else {
      hintEl.classList.add('hint-normal');
      hintEl.innerText = `✓ Stock available: ${stock} units in warehouse`;
    }
  }
}

/**
 * Submit Teacher Request
 */
async function handleRequestSubmit(event) {
  event.preventDefault();
  const item_id = Number(document.getElementById('request-item').value);
  const quantity = Number(document.getElementById('request-qty').value);
  const class_name = document.getElementById('request-class').value.trim();
  const required_date = document.getElementById('request-date').value;
  const request_date = new Date().toISOString().split('T')[0];
  const errorEl = document.getElementById('request-validation-error');

  errorEl.classList.add('hidden');

  try {
    const res = await fetch('/api/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_id, quantity, class_name, request_date, required_date })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to submit request.");

    showToast("Request submitted successfully to Admin!", "success");
    document.getElementById('teacher-request-form').reset();
    document.getElementById('request-stock-hint').innerText = "";
    initFormDates();
    loadAllData();
  } catch (error) {
    errorEl.innerText = `🚨 Submission Rejected: ${error.message}`;
    errorEl.classList.remove('hidden');
  }
}

/**
 * Admin Action: Issue items from teacher request
 */
async function handleIssueRequest(id, itemName, quantity) {
  const confirmMsg = `Are you sure you want to approve this request?\n\nThis will automatically log an Issue transaction of ${quantity} units of "${itemName}" and decrement the Stock balance.`;
  if (!confirm(confirmMsg)) return;

  try {
    const res = await fetch(`/api/requests/${id}/issue`, {
      method: 'POST'
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to issue request.");

    showToast(`Issued ${quantity} units of "${itemName}" successfully!`, "success");
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

/**
 * Search filter for Stock Balances Table (Renamed to filter by Item ID)
 */
function filterStockTable(query) {
  const filter = query.toLowerCase();
  const rows = document.querySelectorAll('#stock-table-body tr');
  
  rows.forEach(row => {
    const itemId = row.cells[0]?.innerText.toLowerCase();
    const name = row.cells[1]?.innerText.toLowerCase();
    const group = row.cells[2]?.innerText.toLowerCase();
    
    if (itemId.includes(filter) || name.includes(filter) || group.includes(filter)) {
      row.style.display = "";
    } else {
      row.style.display = "none";
    }
  });
}

/**
 * Create and show a flying toast notification
 */
function showToast(message, type = "success") {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const icon = type === "success" 
    ? "✓" 
    : "✕";

  toast.innerHTML = `
    <span class="toast-icon">${icon}</span>
    <span class="toast-message">${message}</span>
  `;

  container.appendChild(toast);

  // Auto-remove toast after 4.5 seconds
  setTimeout(() => {
    toast.style.animation = "slide-in-toast 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) reverse forwards";
    setTimeout(() => toast.remove(), 300);
  }, 4500);
}

// ----------------------------------------------------
// CRUD HELPER CLICK HANDLERS (EDIT & DELETE)
// ----------------------------------------------------

// Edit Setup Master Click
function handleEditMasterClick(table, id, name) {
  document.getElementById('generic-table-name').value = table;
  document.getElementById('generic-id-hidden').value = id;
  document.getElementById('generic-entry-name').value = name;

  const labelMap = {
    groups: 'Group',
    ledgers: 'Ledger',
    units: 'Unit',
    sub_ledgers: 'Sub-ledger',
    unders: 'Under',
    paymodes: 'Paymode'
  };
  const label = labelMap[table] || 'Master';
  document.getElementById('generic-modal-title').innerText = `Edit ${label}`;
  document.getElementById('generic-label-name').innerText = `${label} Name *`;
  
  openModal('generic-master-modal');
}

// Delete Setup Master Click
async function handleDeleteMaster(table, id, name) {
  if (!confirm(`Are you sure you want to delete the master entry "${name}"?`)) return;
  try {
    const res = await fetch(`/api/masters/${table}/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to delete master entry.");
    showToast("Master entry deleted successfully.", "success");
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

// Edit User Click
function handleEditUserClick(id) {
  const user = state.users.find(u => u.id === id);
  if (!user) return;

  document.getElementById('user-id-hidden').value = id;
  document.getElementById('user-name').value = user.name;
  document.getElementById('user-email').value = user.email;
  document.getElementById('user-password').value = ""; // Empty password means keep old one
  document.getElementById('user-password').removeAttribute('required'); // Password optional on update
  document.getElementById('user-role').value = user.role;

  const modal = document.getElementById('user-modal');
  modal.querySelector('.modal-header h2').innerText = "Edit User Account";

  openModal('user-modal');
}

// Delete User Click
async function handleDeleteUser(id, name) {
  if (!confirm(`Are you sure you want to delete user account "${name}"?`)) return;
  try {
    const res = await fetch(`/api/users/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to delete user account.");
    showToast("User account deleted.", "success");
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

// Edit PO Click
function handleEditPOClick(id) {
  const po = state.purchase_orders.find(p => p.id === id);
  if (!po) return;

  document.getElementById('po-id-hidden').value = id;
  document.getElementById('po-number').value = po.po_number;
  document.getElementById('po-date').value = po.po_date.split('T')[0];
  document.getElementById('po-notes').value = po.notes || "";

  const modal = document.getElementById('po-modal');
  modal.querySelector('.modal-header h2').innerText = "Edit Purchase Order";

  openModal('po-modal');
}

// Delete PO Click
async function handleDeletePO(id, po_number) {
  if (!confirm(`Are you sure you want to delete Purchase Order "${po_number}"?`)) return;
  try {
    const res = await fetch(`/api/purchase_orders/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to delete purchase order.");
    showToast("Purchase Order deleted.", "success");
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

// Edit Purchase Click
function handleEditPurchaseClick(id) {
  const p = state.procurements.find(x => x.id === id);
  if (!p) return;

  document.getElementById('purchase-id-hidden').value = id;
  document.getElementById('purchase-po').value = p.purchase_order_id || "";
  document.getElementById('purchase-item').value = p.item_id;
  document.getElementById('purchase-qty').value = p.quantity;
  document.getElementById('purchase-price').value = p.unit_price;
  document.getElementById('purchase-date').value = p.purchase_date.split('T')[0];
  document.getElementById('purchase-paymode').value = p.paymode_id || "";
  document.getElementById('purchase-ledger').value = p.ledger_id || "";

  const modal = document.getElementById('purchase-modal');
  modal.querySelector('.modal-header h2').innerText = "Edit Purchase Transaction";

  openModal('purchase-modal');
}

// Delete Purchase Click
async function handleDeletePurchase(id) {
  if (!confirm("Are you sure you want to delete this purchase entry?\n\nThis will automatically subtract the purchased quantity from stock.")) return;
  try {
    const res = await fetch(`/api/purchases/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to delete purchase ledger.");
    showToast("Purchase deleted and Stock decremented.", "success");
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

// Edit Distribution Click
function handleEditDistributionClick(id) {
  const d = state.distributions.find(x => x.id === id);
  if (!d) return;

  document.getElementById('distribution-id-hidden').value = id;
  document.getElementById('distribution-item').value = d.item_id;
  document.getElementById('distribution-recipient').value = d.recipient_name;
  document.getElementById('distribution-qty').value = d.quantity;
  document.getElementById('distribution-date').value = d.issue_date.split('T')[0];
  document.getElementById('distribution-notes').value = d.notes || "";

  const modal = document.getElementById('distribution-modal');
  modal.querySelector('.modal-header h2').innerText = "Edit Stock Issue";

  openModal('distribution-modal');
}

// Delete Distribution Click
async function handleDeleteDistribution(id) {
  if (!confirm("Are you sure you want to delete this issue record?\n\nThis will return the issued quantity back to stock.")) return;
  try {
    const res = await fetch(`/api/distributions/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to delete distribution ledger.");
    showToast("Issue deleted and stock returned successfully.", "success");
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

// Edit Teacher Request Click
function handleEditRequestClick(id) {
  const r = state.requests.find(x => x.id === id);
  if (!r) return;

  if (r.status === 1) {
    showToast("Issued requests cannot be edited.", "error");
    return;
  }

  document.getElementById('request-id-hidden').value = id;
  document.getElementById('request-modal-item').value = r.item_id;
  document.getElementById('request-modal-qty').value = r.quantity;
  document.getElementById('request-modal-date').value = r.required_date ? r.required_date.split('T')[0] : '';
  document.getElementById('request-modal-class').value = r.class || '';

  const modal = document.getElementById('request-modal');
  modal.querySelector('.modal-header h2').innerText = "Edit Request";

  openModal('request-modal');
}

// Delete Teacher Request Click
async function handleDeleteRequest(id) {
  const r = state.requests.find(x => x.id === id);
  const isApproved = r && r.status === 1;
  const msg = isApproved 
    ? "This request has already been issued!\n\nDeleting it will remove the distribution ledger and ADD the issued quantity back to stock. Are you sure you want to proceed?"
    : "Are you sure you want to delete this teacher request?";

  if (!confirm(msg)) return;

  try {
    const res = await fetch(`/api/requests/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to delete request.");
    showToast(isApproved ? "Request deleted, issue reversed, and stock restored!" : "Teacher request deleted.", "success");
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

// Submit Request modal edit form
async function handleRequestModalSubmit(event) {
  event.preventDefault();
  const id = document.getElementById('request-id-hidden').value;
  const item_id = Number(document.getElementById('request-modal-item').value);
  const quantity = Number(document.getElementById('request-modal-qty').value);
  const required_date = document.getElementById('request-modal-date').value;
  const class_name = document.getElementById('request-modal-class').value.trim();
  
  const r = state.requests.find(x => x.id === Number(id));
  const request_date = r ? r.request_date.split('T')[0] : new Date().toISOString().split('T')[0];

  try {
    const res = await fetch(`/api/requests/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_id, quantity, class_name, request_date, required_date })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to update request.");

    showToast("Request updated successfully!", "success");
    closeModal('request-modal');
    loadAllData();
  } catch (error) {
    showToast(error.message, "error");
  }
}

/**
 * Toggle password field visibility (text <-> password)
 */
function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;

  if (input.type === "password") {
    input.type = "text";
    btn.innerHTML = `
      <svg class="eye-icon" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-7-11-7a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 7 11 7a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
        <line x1="1" y1="1" x2="23" y2="23"/>
      </svg>
    `;
  } else {
    input.type = "password";
    btn.innerHTML = `
      <svg class="eye-icon" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/>
        <circle cx="12" cy="12" r="3"/>
      </svg>
    `;
  }
}
