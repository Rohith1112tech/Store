const { Pool } = require('pg');
require('dotenv').config();

const connectionString = process.env.DATABASE_URL;

// Initialize the PostgreSQL Connection Pool
const pool = connectionString
  ? new Pool({
      connectionString,
      ssl: {
        rejectUnauthorized: false // Required for Render Postgres connections
      }
    })
  : new Pool({
      host: process.env.PGHOST || 'localhost',
      port: process.env.PGPORT || 5432,
      user: process.env.PGUSER || 'postgres',
      password: process.env.PGPASSWORD,
      database: process.env.PGDATABASE || 'stockwise_inventory'
    });

/**
 * Run migrations and seed database if empty
 */
async function initDb() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Users Table (Admin / Teacher roles)
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL CHECK(role IN ('admin', 'teacher')),
        name VARCHAR(255) NOT NULL,
        unique_code VARCHAR(5) UNIQUE,
        must_change_password BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Ensure columns exist for existing databases
    await client.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS unique_code VARCHAR(5) UNIQUE;
    `);
    await client.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT FALSE;
    `);

    // 2. Setup Masters Tables
    await client.query(`
      CREATE TABLE IF NOT EXISTS groups (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS ledgers (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS units (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS sub_ledgers (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS unders (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS paymodes (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL
      )
    `);

    // 3. Items Table (Setup Master linked to Groups & Units)
    // NOTE: SKU column removed. Primary key "id" is now the Item ID.
    await client.query(`
      CREATE TABLE IF NOT EXISTS items (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
        unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
        low_stock_threshold INTEGER DEFAULT 5,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 4. Stock Table (Physical inventory quantities)
    await client.query(`
      CREATE TABLE IF NOT EXISTS stock (
        id SERIAL PRIMARY KEY,
        item_id INTEGER UNIQUE NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0)
      )
    `);

    // 5. Purchase Order (Master setup)
    await client.query(`
      CREATE TABLE IF NOT EXISTS purchase_orders (
        id SERIAL PRIMARY KEY,
        po_number VARCHAR(100) UNIQUE NOT NULL,
        po_date DATE NOT NULL,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 6. Purchases Table (Procurement Transaction Ledger)
    await client.query(`
      CREATE TABLE IF NOT EXISTS purchases (
        id SERIAL PRIMARY KEY,
        purchase_order_id INTEGER REFERENCES purchase_orders(id) ON DELETE SET NULL,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        unit_price NUMERIC(12, 2) NOT NULL CHECK(unit_price >= 0),
        total_cost NUMERIC(15, 2) NOT NULL GENERATED ALWAYS AS (quantity * unit_price) STORED,
        purchase_date DATE NOT NULL,
        paymode_id INTEGER REFERENCES paymodes(id) ON DELETE SET NULL,
        ledger_id INTEGER REFERENCES ledgers(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 7. Teacher Requests Table
    await client.query(`
      CREATE TABLE IF NOT EXISTS requests (
        id SERIAL PRIMARY KEY,
        teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        purpose TEXT,
        class VARCHAR(100),
        required_date DATE,
        status INTEGER NOT NULL DEFAULT 0 CHECK(status IN (0, 1)), -- 0: Requested, 1: Approved/Issued
        request_date DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Ensure columns exist for existing databases
    await client.query(`
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS class VARCHAR(100);
    `);
    await client.query(`
      ALTER TABLE requests ADD COLUMN IF NOT EXISTS required_date DATE;
    `);
    await client.query(`
      ALTER TABLE requests ALTER COLUMN purpose DROP NOT NULL;
    `);
    await client.query(`
      UPDATE requests SET required_date = request_date + INTERVAL '7 days' WHERE required_date IS NULL;
    `);
    await client.query(`
      UPDATE requests SET class = 'General Class' WHERE class IS NULL;
    `);

    // Backfill any items that don't have a stock entry
    await client.query(`
      INSERT INTO stock (item_id, quantity)
      SELECT id, 0 FROM items
      ON CONFLICT (item_id) DO NOTHING;
    `);

    // 8. Distributions Table (Issue Transaction Ledger)
    await client.query(`
      CREATE TABLE IF NOT EXISTS distributions (
        id SERIAL PRIMARY KEY,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        recipient_name VARCHAR(255) NOT NULL,
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        issue_date DATE NOT NULL,
        notes TEXT,
        request_id INTEGER REFERENCES requests(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 9. View for Inventory Master (SKU column references removed)
    await client.query(`
      CREATE OR REPLACE VIEW inventory_master AS
      SELECT 
          i.id AS item_id,
          i.name,
          i.description,
          i.low_stock_threshold,
          g.name AS group_name,
          u.name AS unit_name,
          COALESCE(p.total_procured, 0)::integer AS total_procured,
          COALESCE(d.total_issued, 0)::integer AS total_issued,
          COALESCE(s.quantity, 0)::integer AS remaining_stock
      FROM items i
      LEFT JOIN groups g ON i.group_id = g.id
      LEFT JOIN units u ON i.unit_id = u.id
      LEFT JOIN stock s ON i.id = s.item_id
      LEFT JOIN (
          SELECT item_id, SUM(quantity) AS total_procured
          FROM purchases
          GROUP BY item_id
      ) p ON i.id = p.item_id
      LEFT JOIN (
          SELECT item_id, SUM(quantity) AS total_issued
          FROM distributions
          GROUP BY item_id
      ) d ON i.id = d.item_id;
    `);

    // Seed initial users if empty
    const userCheck = await client.query('SELECT COUNT(*) as count FROM users');
    if (parseInt(userCheck.rows[0].count) === 0) {
      console.log('Seeding initial school system data...');

      // Seed Users
      await client.query(
        "INSERT INTO users (email, password, role, name, unique_code, must_change_password) VALUES ('admin@school.com', 'admin123', 'admin', 'Admin User', '99999', false)"
      );
      await client.query(
        "INSERT INTO users (email, password, role, name, unique_code, must_change_password) VALUES ('teachers@school.com', 'teacher123', 'teacher', 'Teacher User', '12345', true)"
      );

      // Seed Masters
      const groupRes = await client.query("INSERT INTO groups (name) VALUES ('Electronics'), ('Stationery'), ('Office Supplies') RETURNING id");
      const unitRes = await client.query("INSERT INTO units (name) VALUES ('Pcs'), ('Box'), ('Packet') RETURNING id");
      
      await client.query("INSERT INTO ledgers (name) VALUES ('General Fund'), ('Lab Equipment Fund'), ('Library Fund')");
      await client.query("INSERT INTO sub_ledgers (name) VALUES ('Physics Lab Sub-ledger'), ('Chemistry Lab Sub-ledger')");
      await client.query("INSERT INTO unders (name) VALUES ('Asset'), ('Expense')");
      await client.query("INSERT INTO paymodes (name) VALUES ('Cash'), ('Cheque'), ('NetBanking'), ('UPI')");

      // Seed Items
      const electGroup = groupRes.rows[0].id;
      const statGroup = groupRes.rows[1].id;
      const pcsUnit = unitRes.rows[0].id;
      const boxUnit = unitRes.rows[1].id;

      const laptopRes = await client.query(
        'INSERT INTO items (name, description, group_id, unit_id, low_stock_threshold) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        ['Standard Laptop', 'Core i5, 16GB RAM, 512GB SSD', electGroup, pcsUnit, 3]
      );
      const laptopId = laptopRes.rows[0].id;

      const markersRes = await client.query(
        'INSERT INTO items (name, description, group_id, unit_id, low_stock_threshold) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        ['Whiteboard Markers', 'Whiteboard markers (Blue/Black/Red)', statGroup, boxUnit, 5]
      );
      const markersId = markersRes.rows[0].id;

      // Initialize Stock records
      await client.query('INSERT INTO stock (item_id, quantity) VALUES ($1, $2)', [laptopId, 9]);
      await client.query('INSERT INTO stock (item_id, quantity) VALUES ($1, $2)', [markersId, 20]);

      // Seed Purchase Orders
      const poRes = await client.query(
        "INSERT INTO purchase_orders (po_number, po_date, notes) VALUES ('PO-2026-001', '2026-06-01', 'Initial Lab PO') RETURNING id"
      );
      const poId = poRes.rows[0].id;

      const paymodeRes = await client.query("SELECT id FROM paymodes WHERE name = 'NetBanking'");
      const ledgerRes = await client.query("SELECT id FROM ledgers WHERE name = 'Lab Equipment Fund'");

      // Seed Purchases
      await client.query(
        'INSERT INTO purchases (purchase_order_id, item_id, quantity, unit_price, purchase_date, paymode_id, ledger_id) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [poId, laptopId, 10, 45000.00, '2026-06-01', paymodeRes.rows[0].id, ledgerRes.rows[0].id]
      );
      await client.query(
        'INSERT INTO purchases (purchase_order_id, item_id, quantity, unit_price, purchase_date) VALUES (NULL, $1, $2, $3, $4)',
        [markersId, 20, 150.00, '2026-06-02']
      );

      // Seed Teacher Requests
      const teacherRes = await client.query("SELECT id FROM users WHERE email = 'teachers@school.com'");
      const teacherId = teacherRes.rows[0].id;

      // One Pending Request
      await client.query(
        "INSERT INTO requests (teacher_id, item_id, quantity, class, status, request_date, required_date) VALUES ($1, $2, $3, 'Class 10-A', 0, '2026-06-15', '2026-06-22')",
        [teacherId, markersId, 2]
      );

      // One Approved/Issued Request
      const appReqRes = await client.query(
        "INSERT INTO requests (teacher_id, item_id, quantity, class, status, request_date, required_date) VALUES ($1, $2, $3, 'Class 12-B', 1, '2026-06-10', '2026-06-17') RETURNING id",
        [teacherId, laptopId, 1]
      );
      const reqId = appReqRes.rows[0].id;

      // Seed corresponding distribution record
      await client.query(
        "INSERT INTO distributions (item_id, recipient_name, quantity, issue_date, notes, request_id) VALUES ($1, $2, $3, '2026-06-10', 'Issued from Teacher Portal request', $4)",
        [laptopId, 'Teacher User', 1, reqId]
      );
    }

    // Backfill any existing users without unique codes
    const nullCodeUsers = await client.query('SELECT id, email, role FROM users WHERE unique_code IS NULL');
    for (const u of nullCodeUsers.rows) {
      let code;
      while (true) {
        code = Math.floor(10000 + Math.random() * 90000).toString();
        const check = await client.query('SELECT 1 FROM users WHERE unique_code = $1', [code]);
        if (check.rows.length === 0) break;
      }
      
      if (u.email === 'teachers@school.com') {
        const checkSeed = await client.query("SELECT 1 FROM users WHERE unique_code = '12345'");
        if (checkSeed.rows.length === 0) {
          code = '12345';
        }
      } else if (u.email === 'admin@school.com') {
        const checkSeed = await client.query("SELECT 1 FROM users WHERE unique_code = '99999'");
        if (checkSeed.rows.length === 0) {
          code = '99999';
        }
      }

      const userFull = await client.query('SELECT password FROM users WHERE id = $1', [u.id]);
      const password = userFull.rows[0].password;
      const mustChange = (u.role === 'teacher' && password === 'teacher123');

      await client.query('UPDATE users SET unique_code = $1, must_change_password = $2 WHERE id = $3', [code, mustChange, u.id]);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Database migration/seeding failed:', error);
    throw error;
  } finally {
    client.release();
  }
}

// ----------------------------------------------------
// DATABASE API HELPER QUERIES - AUTH & USERS
// ----------------------------------------------------

async function getNewUniqueCode() {
  while (true) {
    const code = Math.floor(10000 + Math.random() * 90000).toString();
    const { rows } = await pool.query('SELECT 1 FROM users WHERE unique_code = $1', [code]);
    if (rows.length === 0) {
      return code;
    }
  }
}

async function getUserByEmail(email) {
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  return rows[0] || null;
}

async function getUsers() {
  const { rows } = await pool.query('SELECT id, email, name, role, unique_code, created_at FROM users ORDER BY name ASC');
  return rows;
}

async function createUser({ email, password, role, name }) {
  const code = await getNewUniqueCode();
  const pwd = password || 'teacher123';
  const mcp = (role === 'teacher' && pwd === 'teacher123');
  const { rows } = await pool.query(
    'INSERT INTO users (email, password, role, name, unique_code, must_change_password) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, email, name, role, unique_code, must_change_password',
    [email.toLowerCase().trim(), pwd, role, name, code, mcp]
  );
  return rows[0];
}

async function updateUser(id, { name, email, password, role }) {
  let query = 'UPDATE users SET name = $1, email = $2, role = $3';
  const params = [name, email.toLowerCase().trim(), role];
  let paramIdx = 4;
  
  if (password) {
    query += `, password = $${paramIdx}`;
    params.push(password);
    paramIdx++;
    
    const mcp = (role === 'teacher' && password === 'teacher123');
    query += `, must_change_password = $${paramIdx}`;
    params.push(mcp);
    paramIdx++;
  }
  
  query += ` WHERE id = $${paramIdx} RETURNING id, email, name, role, unique_code, must_change_password`;
  params.push(Number(id));

  const { rows } = await pool.query(query, params);
  return rows[0];
}

async function deleteUser(id) {
  await pool.query('DELETE FROM users WHERE id = $1', [Number(id)]);
}

async function importUsers(usersList) {
  const client = await pool.connect();
  const importedUsers = [];
  try {
    await client.query('BEGIN');
    for (const u of usersList) {
      if (!u.email || !u.name) continue;
      const email = u.email.toLowerCase().trim();
      const name = u.name.trim();
      const role = 'teacher';
      const password = 'teacher123';
      
      let code;
      while (true) {
        code = Math.floor(10000 + Math.random() * 90000).toString();
        const check = await client.query('SELECT 1 FROM users WHERE unique_code = $1', [code]);
        if (check.rows.length === 0) break;
      }
      
      const res = await client.query(
        `INSERT INTO users (email, password, role, name, unique_code, must_change_password) 
         VALUES ($1, $2, $3, $4, $5, true) 
         ON CONFLICT (email) DO NOTHING 
         RETURNING id, email, name, role, unique_code, must_change_password`,
        [email, password, role, name, code]
      );
      if (res.rows.length > 0) {
        importedUsers.push(res.rows[0]);
      }
    }
    await client.query('COMMIT');
    return importedUsers;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function resetFirstLoginPassword({ email, oldPassword, newPassword }) {
  const user = await getUserByEmail(email);
  if (!user || user.password !== oldPassword || !user.must_change_password) {
    throw new Error('Invalid user state or password verification failed.');
  }
  const { rows } = await pool.query(
    'UPDATE users SET password = $1, must_change_password = false WHERE id = $2 RETURNING id, email, name, role',
    [newPassword, user.id]
  );
  return rows[0];
}

async function resetForgotPassword({ email, uniqueCode, newPassword }) {
  const user = await getUserByEmail(email);
  if (!user || user.unique_code !== uniqueCode) {
    throw new Error('Verification failed. Invalid email or unique 5-digit code.');
  }
  const { rows } = await pool.query(
    'UPDATE users SET password = $1, must_change_password = false WHERE id = $2 RETURNING id, email, name, role',
    [newPassword, user.id]
  );
  return rows[0];
}

// ----------------------------------------------------
// DATABASE API HELPER QUERIES - GENERIC MASTERS
// ----------------------------------------------------

async function getMasterList(table) {
  const allowed = ['groups', 'ledgers', 'units', 'sub_ledgers', 'unders', 'paymodes'];
  if (!allowed.includes(table)) throw new Error('Invalid master table');
  const { rows } = await pool.query(`SELECT * FROM ${table} ORDER BY name ASC`);
  return rows;
}

async function createMaster(table, { name }) {
  const allowed = ['groups', 'ledgers', 'units', 'sub_ledgers', 'unders', 'paymodes'];
  if (!allowed.includes(table)) throw new Error('Invalid master table');
  const { rows } = await pool.query(
    `INSERT INTO ${table} (name) VALUES ($1) RETURNING *`,
    [name]
  );
  return rows[0];
}

async function updateMaster(table, id, { name }) {
  const allowed = ['groups', 'ledgers', 'units', 'sub_ledgers', 'unders', 'paymodes'];
  if (!allowed.includes(table)) throw new Error('Invalid master table');
  const { rows } = await pool.query(
    `UPDATE ${table} SET name = $1 WHERE id = $2 RETURNING *`,
    [name, Number(id)]
  );
  return rows[0];
}

async function deleteMaster(table, id) {
  const allowed = ['groups', 'ledgers', 'units', 'sub_ledgers', 'unders', 'paymodes'];
  if (!allowed.includes(table)) throw new Error('Invalid master table');
  await pool.query(`DELETE FROM ${table} WHERE id = $1`, [Number(id)]);
}

// ----------------------------------------------------
// DATABASE API HELPER QUERIES - ITEMS MASTER
// ----------------------------------------------------

async function getItems() {
  const { rows } = await pool.query('SELECT * FROM inventory_master ORDER BY name ASC');
  return rows;
}

async function getItemById(id) {
  const { rows } = await pool.query('SELECT * FROM inventory_master WHERE item_id = $1', [id]);
  return rows[0] || null;
}

async function createItem({ name, description, group_id, unit_id, low_stock_threshold }) {
  const threshold = low_stock_threshold !== undefined ? Number(low_stock_threshold) : 5;
  const client = await pool.connect();
  let newItem = null;
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'INSERT INTO items (name, description, group_id, unit_id, low_stock_threshold) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [name, description, group_id || null, unit_id || null, threshold]
    );
    const itemId = rows[0].id;
    // Create stock entry
    await client.query('INSERT INTO stock (item_id, quantity) VALUES ($1, 0) ON CONFLICT DO NOTHING', [itemId]);
    await client.query('COMMIT');
    
    newItem = await getItemById(itemId);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return newItem;
}

async function updateItem(id, { name, description, group_id, unit_id, low_stock_threshold }) {
  const threshold = low_stock_threshold !== undefined ? Number(low_stock_threshold) : 5;
  await pool.query(
    'UPDATE items SET name = $1, description = $2, group_id = $3, unit_id = $4, low_stock_threshold = $5 WHERE id = $6',
    [name, description, group_id || null, unit_id || null, threshold, Number(id)]
  );
  return getItemById(id);
}

async function deleteItem(id) {
  await pool.query('DELETE FROM items WHERE id = $1', [Number(id)]);
}

// ----------------------------------------------------
// DATABASE API HELPER QUERIES - PURCHASE ORDERS
// ----------------------------------------------------

async function getPurchaseOrders() {
  const { rows } = await pool.query('SELECT * FROM purchase_orders ORDER BY po_date DESC, id DESC');
  return rows;
}

async function createPurchaseOrder({ po_number, po_date, notes }) {
  const { rows } = await pool.query(
    'INSERT INTO purchase_orders (po_number, po_date, notes) VALUES ($1, $2, $3) RETURNING *',
    [po_number, po_date, notes || null]
  );
  return rows[0];
}

async function updatePurchaseOrder(id, { po_number, po_date, notes }) {
  const { rows } = await pool.query(
    'UPDATE purchase_orders SET po_number = $1, po_date = $2, notes = $3 WHERE id = $4 RETURNING *',
    [po_number, po_date, notes || null, Number(id)]
  );
  return rows[0];
}

async function deletePurchaseOrder(id) {
  await pool.query('DELETE FROM purchase_orders WHERE id = $1', [Number(id)]);
}

// ----------------------------------------------------
// DATABASE API HELPER QUERIES - PURCHASES & STOCK CORRECTIONS
// ----------------------------------------------------

async function getPurchases() {
  const { rows } = await pool.query(`
    SELECT p.*, i.name as item_name, po.po_number, pm.name as paymode_name, lg.name as ledger_name
    FROM purchases p
    JOIN items i ON p.item_id = i.id
    LEFT JOIN purchase_orders po ON p.purchase_order_id = po.id
    LEFT JOIN paymodes pm ON p.paymode_id = pm.id
    LEFT JOIN ledgers lg ON p.ledger_id = lg.id
    ORDER BY p.purchase_date DESC, p.id DESC
  `);
  return rows.map(r => ({
    ...r,
    unit_price: parseFloat(r.unit_price),
    total_cost: parseFloat(r.total_cost)
  }));
}

async function createPurchase({ purchase_order_id, item_id, quantity, unit_price, purchase_date, paymode_id, ledger_id }) {
  const client = await pool.connect();
  let purchaseId = null;
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'INSERT INTO purchases (purchase_order_id, item_id, quantity, unit_price, purchase_date, paymode_id, ledger_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
      [purchase_order_id || null, Number(item_id), Number(quantity), parseFloat(unit_price), purchase_date, paymode_id || null, ledger_id || null]
    );
    purchaseId = rows[0].id;
    // Update Stock table
    await client.query(
      'INSERT INTO stock (item_id, quantity) VALUES ($1, $2) ON CONFLICT (item_id) DO UPDATE SET quantity = stock.quantity + EXCLUDED.quantity',
      [Number(item_id), Number(quantity)]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return purchaseId;
}

async function updatePurchase(id, { purchase_order_id, item_id, quantity, unit_price, purchase_date, paymode_id, ledger_id }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    // 1. Fetch old purchase info
    const oldRes = await client.query('SELECT item_id, quantity FROM purchases WHERE id = $1', [Number(id)]);
    const oldP = oldRes.rows[0];
    if (!oldP) throw new Error('Purchase record not found');

    // 2. Update purchase details
    await client.query(
      'UPDATE purchases SET purchase_order_id = $1, item_id = $2, quantity = $3, unit_price = $4, purchase_date = $5, paymode_id = $6, ledger_id = $7 WHERE id = $8',
      [purchase_order_id || null, Number(item_id), Number(quantity), parseFloat(unit_price), purchase_date, paymode_id || null, ledger_id || null, Number(id)]
    );

    // 3. Adjust Stock levels
    if (oldP.item_id === Number(item_id)) {
      // Stock adjusted by diff: stock = stock - old_quantity + new_quantity
      await client.query('UPDATE stock SET quantity = quantity - $1 + $2 WHERE item_id = $3', [oldP.quantity, Number(quantity), Number(item_id)]);
    } else {
      // Decrement stock from old item
      await client.query('UPDATE stock SET quantity = quantity - $1 WHERE item_id = $2', [oldP.quantity, oldP.item_id]);
      // Increment stock for new item
      await client.query(
        'INSERT INTO stock (item_id, quantity) VALUES ($1, $2) ON CONFLICT (item_id) DO UPDATE SET quantity = stock.quantity + EXCLUDED.quantity',
        [Number(item_id), Number(quantity)]
      );
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return true;
}

async function deletePurchase(id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Fetch purchase details
    const oldRes = await client.query('SELECT item_id, quantity FROM purchases WHERE id = $1', [Number(id)]);
    const oldP = oldRes.rows[0];
    if (!oldP) throw new Error('Purchase record not found');

    // 2. Decrement physical stock
    await client.query('UPDATE stock SET quantity = quantity - $1 WHERE item_id = $2', [oldP.quantity, oldP.item_id]);

    // 3. Delete record
    await client.query('DELETE FROM purchases WHERE id = $1', [Number(id)]);

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return true;
}

// ----------------------------------------------------
// DATABASE API HELPER QUERIES - STOCK BALANCE
// ----------------------------------------------------

async function getStockList() {
  const { rows } = await pool.query(`
    SELECT 
        i.id AS item_id,
        i.name AS item_name,
        g.name AS group_name,
        u.name AS unit_name,
        i.low_stock_threshold,
        COALESCE(s.quantity, 0)::integer AS quantity
    FROM items i
    LEFT JOIN stock s ON i.id = s.item_id
    LEFT JOIN groups g ON i.group_id = g.id
    LEFT JOIN units u ON i.unit_id = u.id
    ORDER BY i.name ASC
  `);
  return rows;
}

// ----------------------------------------------------
// DATABASE API HELPER QUERIES - MANUAL ISSUES & CORRECTIONS
// ----------------------------------------------------

async function getDistributions() {
  const { rows } = await pool.query(`
    SELECT d.*, i.name as item_name
    FROM distributions d
    JOIN items i ON d.item_id = i.id
    ORDER BY d.issue_date DESC, d.id DESC
  `);
  return rows;
}

async function createDistribution({ item_id, recipient_name, quantity, issue_date, notes }) {
  const client = await pool.connect();
  let errorMsg = null;
  let distId = null;
  try {
    await client.query('BEGIN');
    const stockRes = await client.query('SELECT quantity FROM stock WHERE item_id = $1', [Number(item_id)]);
    const currentStock = stockRes.rows[0]?.quantity || 0;

    if (currentStock < Number(quantity)) {
      const itemRes = await client.query('SELECT name FROM items WHERE id = $1', [Number(item_id)]);
      errorMsg = `Insufficient stock for "${itemRes.rows[0]?.name}". Available: ${currentStock}, Requested: ${quantity}`;
    }

    if (errorMsg) {
      await client.query('ROLLBACK');
    } else {
      // Decrement stock
      await client.query('UPDATE stock SET quantity = quantity - $1 WHERE item_id = $2', [Number(quantity), Number(item_id)]);
      // Insert distribution
      const { rows } = await client.query(
        'INSERT INTO distributions (item_id, recipient_name, quantity, issue_date, notes, request_id) VALUES ($1, $2, $3, $4, $5, NULL) RETURNING id',
        [Number(item_id), recipient_name, Number(quantity), issue_date, notes || null]
      );
      distId = rows[0].id;
      await client.query('COMMIT');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  if (errorMsg) {
    throw new Error(errorMsg);
  }
  return distId;
}

async function updateDistribution(id, { item_id, recipient_name, quantity, issue_date, notes }) {
  const client = await pool.connect();
  let errorMsg = null;
  try {
    await client.query('BEGIN');

    // 1. Fetch old distribution record
    const oldRes = await client.query('SELECT item_id, quantity FROM distributions WHERE id = $1', [Number(id)]);
    const oldD = oldRes.rows[0];
    if (!oldD) throw new Error('Issue record not found');

    // 2. Validate stock availability for update
    if (oldD.item_id === Number(item_id)) {
      const stockRes = await client.query('SELECT quantity FROM stock WHERE item_id = $1', [Number(item_id)]);
      const currentStock = stockRes.rows[0]?.quantity || 0;
      if (currentStock + oldD.quantity < Number(quantity)) {
        errorMsg = `Insufficient stock. Current available: ${currentStock}, New request requires: ${quantity}`;
      } else {
        // Adjust stock: quantity = quantity + old_qty - new_qty
        await client.query('UPDATE stock SET quantity = quantity + $1 - $2 WHERE item_id = $3', [oldD.quantity, Number(quantity), Number(item_id)]);
      }
    } else {
      // Different Item: decrement from new item, increment old item
      const stockRes = await client.query('SELECT quantity FROM stock WHERE item_id = $1', [Number(item_id)]);
      const currentStock = stockRes.rows[0]?.quantity || 0;
      if (currentStock < Number(quantity)) {
        errorMsg = `Insufficient stock for new item. Available: ${currentStock}, Requested: ${quantity}`;
      } else {
        // Increment old item
        await client.query('UPDATE stock SET quantity = quantity + $1 WHERE item_id = $2', [oldD.quantity, oldD.item_id]);
        // Decrement new item
        await client.query('UPDATE stock SET quantity = quantity - $1 WHERE item_id = $2', [Number(quantity), Number(item_id)]);
      }
    }

    if (errorMsg) {
      await client.query('ROLLBACK');
    } else {
      // 3. Update record
      await client.query(
        'UPDATE distributions SET item_id = $1, recipient_name = $2, quantity = $3, issue_date = $4, notes = $5 WHERE id = $6',
        [Number(item_id), recipient_name, Number(quantity), issue_date, notes || null, Number(id)]
      );
      await client.query('COMMIT');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  if (errorMsg) {
    throw new Error(errorMsg);
  }
  return true;
}

async function deleteDistribution(id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Fetch distribution
    const oldRes = await client.query('SELECT item_id, quantity FROM distributions WHERE id = $1', [Number(id)]);
    const oldD = oldRes.rows[0];
    if (!oldD) throw new Error('Issue record not found');

    // 2. Increment stock back
    await client.query('UPDATE stock SET quantity = quantity + $1 WHERE item_id = $2', [oldD.quantity, oldD.item_id]);

    // 3. Delete record
    await client.query('DELETE FROM distributions WHERE id = $1', [Number(id)]);

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return true;
}

// ----------------------------------------------------
// DATABASE API HELPER QUERIES - TEACHER REQUESTS & AGGREGATIONS
// ----------------------------------------------------

async function getRequests(userId = null) {
  let query = `
    SELECT r.*, i.name as item_name, u.name as teacher_name, u.email as teacher_email
    FROM requests r
    JOIN items i ON r.item_id = i.id
    JOIN users u ON r.teacher_id = u.id
  `;
  const params = [];
  if (userId) {
    query += ' WHERE r.teacher_id = $1';
    params.push(userId);
  }
  query += ' ORDER BY r.status ASC, r.request_date DESC, r.id DESC';
  
  const { rows } = await pool.query(query, params);
  return rows;
}

async function createRequest({ teacher_id, item_id, quantity, class_name, request_date, required_date }) {
  const { rows } = await pool.query(
    'INSERT INTO requests (teacher_id, item_id, quantity, class, status, request_date, required_date) VALUES ($1, $2, $3, $4, 0, $5, $6) RETURNING *',
    [Number(teacher_id), Number(item_id), Number(quantity), class_name, request_date, required_date]
  );
  return rows[0];
}

async function updateRequest(id, { item_id, quantity, class_name, request_date, required_date }) {
  // Can only update if status is 0 (Pending)
  const { rows } = await pool.query(
    'UPDATE requests SET item_id = $1, quantity = $2, class = $3, request_date = $4, required_date = $5 WHERE id = $6 AND status = 0 RETURNING *',
    [Number(item_id), Number(quantity), class_name, request_date, required_date, Number(id)]
  );
  if (rows.length === 0) {
    throw new Error('Request not found or has already been issued (cannot edit approved requests).');
  }
  return rows[0];
}

async function deleteRequest(id) {
  // If status is 1, decrement distributions and increment stock first
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const reqRes = await client.query('SELECT status, item_id, quantity FROM requests WHERE id = $1', [Number(id)]);
    const request = reqRes.rows[0];
    if (!request) throw new Error('Request not found');

    if (request.status === 1) {
      // If approved, we must return stock back!
      await client.query('UPDATE stock SET quantity = quantity + $1 WHERE item_id = $2', [request.quantity, request.item_id]);
      await client.query('DELETE FROM distributions WHERE request_id = $1', [Number(id)]);
    }

    await client.query('DELETE FROM requests WHERE id = $1', [Number(id)]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return true;
}

async function issueRequest(requestId) {
  const client = await pool.connect();
  let errorMsg = null;
  try {
    await client.query('BEGIN');

    // 1. Get request detail
    const reqRes = await client.query(`
      SELECT r.*, u.name as teacher_name, i.name as item_name
      FROM requests r
      JOIN users u ON r.teacher_id = u.id
      JOIN items i ON r.item_id = i.id
      WHERE r.id = $1
    `, [Number(requestId)]);
    
    const request = reqRes.rows[0];
    if (!request) {
      errorMsg = 'Request not found';
    } else if (request.status === 1) {
      errorMsg = 'Request has already been issued';
    } else {
      // 2. Fetch current physical stock
      const stockRes = await client.query('SELECT quantity FROM stock WHERE item_id = $1', [request.item_id]);
      const currentStock = stockRes.rows[0]?.quantity || 0;

      if (currentStock < request.quantity) {
        errorMsg = `Insufficient stock for "${request.item_name}". Available: ${currentStock}, Requested: ${request.quantity}`;
      } else {
        // 3. Update request status to Approved/Issued (1)
        await client.query('UPDATE requests SET status = 1 WHERE id = $1', [request.id]);

        // 4. Decrement Stock table
        await client.query('UPDATE stock SET quantity = quantity - $1 WHERE item_id = $2', [request.quantity, request.item_id]);

        // 5. Insert distribution ledger
        const today = new Date().toISOString().split('T')[0];
        await client.query(
          'INSERT INTO distributions (item_id, recipient_name, quantity, issue_date, notes, request_id) VALUES ($1, $2, $3, $4, $5, $6)',
          [
            request.item_id,
            request.teacher_name,
            request.quantity,
            today,
            `Approved Teacher request ID: ${request.id}. Purpose: ${request.purpose}`,
            request.id
          ]
        );
      }
    }

    if (errorMsg) {
      await client.query('ROLLBACK');
    } else {
      await client.query('COMMIT');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  if (errorMsg) {
    throw new Error(errorMsg);
  }
  return true;
}

/**
 * Get Aggregated Request Summary
 * 5 teachers asking 2 2 charts = shows total requested (10), stock available (1), net needed (9).
 */
async function getRequestsSummary() {
  const { rows } = await pool.query(`
    SELECT 
        i.id AS item_id,
        i.name AS item_name,
        COALESCE(r.total_requested, 0)::integer AS total_requested,
        COALESCE(s.quantity, 0)::integer AS available_stock,
        GREATEST(0, COALESCE(r.total_requested, 0) - COALESCE(s.quantity, 0))::integer AS net_needed
    FROM items i
    JOIN (
        SELECT item_id, SUM(quantity) AS total_requested
        FROM requests
        WHERE status = 0
        GROUP BY item_id
    ) r ON i.id = r.item_id
    LEFT JOIN stock s ON i.id = s.item_id
    ORDER BY i.name ASC;
  `);
  return rows;
}

// ----------------------------------------------------
// DATABASE API HELPER QUERIES - DASHBOARD AGGREGATES
// ----------------------------------------------------

async function getDashboardStats() {
  const items = await getItems();
  const totalItems = items.length;
  const lowStockItems = items.filter(item => item.remaining_stock <= item.low_stock_threshold).length;
  
  const purchaseCostRes = await pool.query('SELECT SUM(total_cost) as total FROM purchases');
  const totalProcuredCost = parseFloat(purchaseCostRes.rows[0].total) || 0;

  const pendingRequestsRes = await pool.query('SELECT COUNT(*) as count FROM requests WHERE status = 0');
  const pendingRequestsCount = parseInt(pendingRequestsRes.rows[0].count) || 0;

  const totalCurrentStock = items.reduce((acc, item) => acc + item.remaining_stock, 0);
  const pendingRequests = await getRequests();

  return {
    totalItems,
    lowStockItems,
    totalProcuredCost,
    totalCurrentStock,
    pendingRequestsCount,
    pendingRequests: pendingRequests.filter(r => r.status === 0),
    items
  };
}

module.exports = {
  pool,
  initDb,
  // Users
  getUserByEmail,
  getUsers,
  createUser,
  updateUser,
  deleteUser,
  importUsers,
  resetFirstLoginPassword,
  resetForgotPassword,
  // Setup Masters Generic
  getMasterList,
  createMaster,
  updateMaster,
  deleteMaster,
  // Items Master
  getItems,
  createItem,
  updateItem,
  deleteItem,
  // Purchase Orders
  getPurchaseOrders,
  createPurchaseOrder,
  updatePurchaseOrder,
  deletePurchaseOrder,
  // Purchases (Procurements)
  getPurchases,
  createPurchase,
  updatePurchase,
  deletePurchase,
  // Stock
  getStockList,
  // Requests (Teacher portal)
  getRequests,
  createRequest,
  updateRequest,
  deleteRequest,
  issueRequest,
  getRequestsSummary,
  // Distributions (Issues)
  getDistributions,
  createDistribution,
  updateDistribution,
  deleteDistribution,
  // Dashboard Aggregates
  getDashboardStats
};
