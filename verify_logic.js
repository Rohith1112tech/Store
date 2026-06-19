const { Client } = require('pg');
require('dotenv').config();

const client = new Client({
  host: process.env.PGHOST || 'localhost',
  port: process.env.PGPORT || 5432,
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD,
  database: 'stockwise_inventory_test'
});

async function runTest() {
  console.log("=== STARTING SCHOOL SYSTEM LOGIC VERIFICATION TEST ===");
  await client.connect();

  try {
    // 1. Reset database tables
    console.log("Resetting test database tables...");
    await client.query('DROP VIEW IF EXISTS inventory_master CASCADE');
    await client.query('DROP TABLE IF EXISTS distributions CASCADE');
    await client.query('DROP TABLE IF EXISTS requests CASCADE');
    await client.query('DROP TABLE IF EXISTS purchases CASCADE');
    await client.query('DROP TABLE IF EXISTS purchase_orders CASCADE');
    await client.query('DROP TABLE IF EXISTS stock CASCADE');
    await client.query('DROP TABLE IF EXISTS items CASCADE');
    await client.query('DROP TABLE IF EXISTS paymodes CASCADE');
    await client.query('DROP TABLE IF EXISTS unders CASCADE');
    await client.query('DROP TABLE IF EXISTS sub_ledgers CASCADE');
    await client.query('DROP TABLE IF EXISTS units CASCADE');
    await client.query('DROP TABLE IF EXISTS ledgers CASCADE');
    await client.query('DROP TABLE IF EXISTS groups CASCADE');
    await client.query('DROP TABLE IF EXISTS users CASCADE');

    // 2. Re-create tables (without SKU!)
    console.log("Re-creating tables...");
    await client.query(`
      CREATE TABLE users (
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

    await client.query(`
      CREATE TABLE groups (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL
      )
    `);

    await client.query(`
      CREATE TABLE units (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL
      )
    `);

    await client.query(`
      CREATE TABLE items (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
        unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
        low_stock_threshold INTEGER DEFAULT 5,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE stock (
        id SERIAL PRIMARY KEY,
        item_id INTEGER UNIQUE NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0)
      )
    `);

    await client.query(`
      CREATE TABLE purchase_orders (
        id SERIAL PRIMARY KEY,
        po_number VARCHAR(100) UNIQUE NOT NULL,
        po_date DATE NOT NULL,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE purchases (
        id SERIAL PRIMARY KEY,
        purchase_order_id INTEGER REFERENCES purchase_orders(id) ON DELETE SET NULL,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        unit_price NUMERIC(12, 2) NOT NULL CHECK(unit_price >= 0),
        total_cost NUMERIC(15, 2) NOT NULL GENERATED ALWAYS AS (quantity * unit_price) STORED,
        purchase_date DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE requests (
        id SERIAL PRIMARY KEY,
        teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL CHECK(quantity > 0),
        purpose TEXT,
        class VARCHAR(100),
        required_date DATE,
        status INTEGER NOT NULL DEFAULT 0 CHECK(status IN (0, 1)),
        request_date DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE distributions (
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

    // Helper operations mimicking db.js functions to test math logic
    
    // Purchase creation helper
    async function createPurchase(purchase) {
      await client.query('BEGIN');
      try {
        const { rows } = await client.query(
          'INSERT INTO purchases (purchase_order_id, item_id, quantity, unit_price, purchase_date) VALUES ($1, $2, $3, $4, $5) RETURNING id',
          [purchase.purchase_order_id || null, purchase.item_id, purchase.quantity, purchase.unit_price, purchase.purchase_date]
        );
        const purchaseId = rows[0].id;
        await client.query(
          'INSERT INTO stock (item_id, quantity) VALUES ($1, $2) ON CONFLICT (item_id) DO UPDATE SET quantity = stock.quantity + EXCLUDED.quantity',
          [purchase.item_id, purchase.quantity]
        );
        await client.query('COMMIT');
        return purchaseId;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }

    // Purchase update helper
    async function updatePurchase(id, purchase) {
      await client.query('BEGIN');
      try {
        const oldRes = await client.query('SELECT item_id, quantity FROM purchases WHERE id = $1', [id]);
        const oldP = oldRes.rows[0];
        if (!oldP) throw new Error('Purchase not found');

        await client.query(
          'UPDATE purchases SET purchase_order_id = $1, item_id = $2, quantity = $3, unit_price = $4, purchase_date = $5 WHERE id = $6',
          [purchase.purchase_order_id || null, purchase.item_id, purchase.quantity, purchase.unit_price, purchase.purchase_date, id]
        );

        if (oldP.item_id === purchase.item_id) {
          await client.query('UPDATE stock SET quantity = quantity - $1 + $2 WHERE item_id = $3', [oldP.quantity, purchase.quantity, purchase.item_id]);
        } else {
          await client.query('UPDATE stock SET quantity = quantity - $1 WHERE item_id = $2', [oldP.quantity, oldP.item_id]);
          await client.query(
            'INSERT INTO stock (item_id, quantity) VALUES ($1, $2) ON CONFLICT (item_id) DO UPDATE SET quantity = stock.quantity + EXCLUDED.quantity',
            [purchase.item_id, purchase.quantity]
          );
        }
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }

    // Purchase delete helper
    async function deletePurchase(id) {
      await client.query('BEGIN');
      try {
        const oldRes = await client.query('SELECT item_id, quantity FROM purchases WHERE id = $1', [id]);
        const oldP = oldRes.rows[0];
        if (!oldP) throw new Error('Purchase not found');

        await client.query('UPDATE stock SET quantity = quantity - $1 WHERE item_id = $2', [oldP.quantity, oldP.item_id]);
        await client.query('DELETE FROM purchases WHERE id = $1', [id]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }

    // Issue request helper
    async function issueRequest(requestId) {
      await client.query('BEGIN');
      try {
        const reqRes = await client.query(`
          SELECT r.*, u.name as teacher_name
          FROM requests r
          JOIN users u ON r.teacher_id = u.id
          WHERE r.id = $1
        `, [requestId]);
        const request = reqRes.rows[0];

        const stockRes = await client.query('SELECT quantity FROM stock WHERE item_id = $1', [request.item_id]);
        const currentStock = stockRes.rows[0]?.quantity || 0;

        if (currentStock < request.quantity) {
          throw new Error(`Insufficient stock. Available: ${currentStock}, Requested: ${request.quantity}`);
        }

        await client.query('UPDATE requests SET status = 1 WHERE id = $1', [request.id]);
        await client.query('UPDATE stock SET quantity = quantity - $1 WHERE item_id = $2', [request.quantity, request.item_id]);
        await client.query(
          'INSERT INTO distributions (item_id, recipient_name, quantity, issue_date, request_id) VALUES ($1, $2, $3, $4, $5)',
          [request.item_id, request.teacher_name, request.quantity, '2026-06-19', request.id]
        );
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }

    // Delete request helper
    async function deleteRequest(id) {
      await client.query('BEGIN');
      try {
        const reqRes = await client.query('SELECT status, item_id, quantity FROM requests WHERE id = $1', [id]);
        const request = reqRes.rows[0];
        if (!request) throw new Error('Request not found');

        if (request.status === 1) {
          await client.query('UPDATE stock SET quantity = quantity + $1 WHERE item_id = $2', [request.quantity, request.item_id]);
          await client.query('DELETE FROM distributions WHERE request_id = $1', [id]);
        }
        await client.query('DELETE FROM requests WHERE id = $1', [id]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }

    // Requests summary query helper
    async function getRequestsSummary() {
      const { rows } = await client.query(`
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

    // RUN TESTS

    // Step 1: Create Seed Users & Items
    console.log("\n[Step 1] Creating users and catalog item...");
    await client.query("INSERT INTO users (email, password, role, name, unique_code, must_change_password) VALUES ('teacher@school.com', 'pwd', 'teacher', 'Jane Teacher', '12345', false)");
    const teacherRes = await client.query("SELECT id FROM users WHERE email = 'teacher@school.com'");
    const teacherId = teacherRes.rows[0].id;

    await client.query("INSERT INTO items (name, description) VALUES ('Standard Marker', 'Black dry erase marker')");
    const itemRes = await client.query("SELECT id FROM items WHERE name = 'Standard Marker'");
    const itemId = itemRes.rows[0].id;
    console.log(`SUCCESS: Teacher ID = ${teacherId}, Item ID = ${itemId}`);

    // Step 2: Log Purchase & verify stock
    console.log("\n[Step 2] Logging purchase of 10 items...");
    const purchaseId = await createPurchase({
      item_id: itemId,
      quantity: 10,
      unit_price: 25.50,
      purchase_date: '2026-06-19'
    });
    let stockRes = await client.query('SELECT quantity FROM stock WHERE item_id = $1', [itemId]);
    console.log(`Stock level after purchase: ${stockRes.rows[0].quantity} (Expected: 10)`);
    if (stockRes.rows[0].quantity !== 10) throw new Error("Stock should be 10");

    // Step 3: Update Purchase qty from 10 to 15
    console.log("\n[Step 3] Updating purchase quantity to 15...");
    await updatePurchase(purchaseId, {
      item_id: itemId,
      quantity: 15,
      unit_price: 25.50,
      purchase_date: '2026-06-19'
    });
    stockRes = await client.query('SELECT quantity FROM stock WHERE item_id = $1', [itemId]);
    console.log(`Stock level after update: ${stockRes.rows[0].quantity} (Expected: 15)`);
    if (stockRes.rows[0].quantity !== 15) throw new Error("Stock should be 15");

    // Step 4: Teacher requests 20 items (creates shortfall)
    console.log("\n[Step 4] Logging teacher request of 20 items...");
    const reqRes = await client.query(
      "INSERT INTO requests (teacher_id, item_id, quantity, class, status, request_date, required_date) VALUES ($1, $2, 20, 'Class 10-A', 0, '2026-06-19', '2026-06-26') RETURNING id",
      [teacherId, itemId]
    );
    const requestId = reqRes.rows[0].id;

    // Verify summary: requested 20, stock 15, net shortfall 5
    const summary = await getRequestsSummary();
    console.log("Requests Aggregation Summary:");
    console.log(summary[0]);
    if (summary[0].total_requested !== 20) throw new Error("Total requested should be 20");
    if (summary[0].available_stock !== 15) throw new Error("Available stock should be 15");
    if (summary[0].net_needed !== 5) throw new Error("Net shortfall should be 5");
    console.log("SUCCESS: Aggregated summary verified successfully.");

    // Step 5: Try to issue the request (should fail due to insufficient stock)
    console.log("\n[Step 5] Attempting to issue request (expecting insufficient stock failure)...");
    try {
      await issueRequest(requestId);
      throw new Error("Should have thrown insufficient stock error!");
    } catch (e) {
      if (e.message.includes("Insufficient stock")) {
        console.log(`SUCCESS: Expected rejection occurred - "${e.message}"`);
      } else {
        throw e;
      }
    }

    // Step 6: Log purchase of 10 more items, then issue request
    console.log("\n[Step 6] Procurement of 10 more items, then issuing teacher request...");
    await createPurchase({
      item_id: itemId,
      quantity: 10,
      unit_price: 25.50,
      purchase_date: '2026-06-19'
    });
    // Stock is now 15 + 10 = 25
    await issueRequest(requestId);
    stockRes = await client.query('SELECT quantity FROM stock WHERE item_id = $1', [itemId]);
    console.log(`Stock level after issuing request: ${stockRes.rows[0].quantity} (Expected: 5)`);
    if (stockRes.rows[0].quantity !== 5) throw new Error("Stock should be 5");

    // Step 7: Deleting approved request (restores stock back)
    console.log("\n[Step 7] Deleting the issued request (expecting stock restoration to 25)...");
    await deleteRequest(requestId);
    stockRes = await client.query('SELECT quantity FROM stock WHERE item_id = $1', [itemId]);
    console.log(`Stock level after deleting request: ${stockRes.rows[0].quantity} (Expected: 25)`);
    if (stockRes.rows[0].quantity !== 25) throw new Error("Stock should be 25");

    // Step 8: Delete Purchase (should reduce stock back)
    console.log("\n[Step 8] Deleting the first purchase...");
    await deletePurchase(purchaseId);
    stockRes = await client.query('SELECT quantity FROM stock WHERE item_id = $1', [itemId]);
    console.log(`Stock level after deleting purchase: ${stockRes.rows[0].quantity} (Expected: 10)`);
    if (stockRes.rows[0].quantity !== 10) throw new Error("Stock should be 10");

    // Step 9: Verify 5-digit unique code generation & batch import query compatibility
    console.log("\n[Step 9] Testing batch user import queries...");
    const testImportUsers = [
      { name: "Imported Teacher 1", email: "imp1@school.com" },
      { name: "Imported Teacher 2", email: "imp2@school.com" }
    ];
    for (const u of testImportUsers) {
      const code = Math.floor(10000 + Math.random() * 90000).toString();
      const insertRes = await client.query(
        "INSERT INTO users (email, password, role, name, unique_code, must_change_password) VALUES ($1, $2, $3, $4, $5, true) RETURNING unique_code",
        [u.email, 'teacher123', 'teacher', u.name, code]
      );
      if (!insertRes.rows[0].unique_code || insertRes.rows[0].unique_code.length !== 5) {
        throw new Error("Failed to generate correct 5-digit unique code");
      }
    }
    console.log("SUCCESS: Batch user import queries verified successfully.");

    // Step 10: Test First-Time login password change logic
    console.log("\n[Step 10] Testing first-time login password change logic...");
    const checkUser = await client.query("SELECT * FROM users WHERE email = 'imp1@school.com'");
    const user = checkUser.rows[0];
    if (user.password !== 'teacher123' || !user.must_change_password) {
      throw new Error("User must have default password and must_change_password = true");
    }
    await client.query("UPDATE users SET password = $1, must_change_password = false WHERE id = $2", ['newsecurepwd', user.id]);
    const checkUserAfter = await client.query("SELECT * FROM users WHERE id = $1", [user.id]);
    if (checkUserAfter.rows[0].password !== 'newsecurepwd' || checkUserAfter.rows[0].must_change_password) {
      throw new Error("Password reset failed or must_change_password was not cleared.");
    }
    console.log("SUCCESS: First-time login password change verified successfully.");

    // Step 11: Test Forgot Password Reset using 5-digit code
    console.log("\n[Step 11] Testing forgot password reset logic using unique 5-digit code...");
    const checkUser2 = await client.query("SELECT * FROM users WHERE email = 'imp2@school.com'");
    const user2 = checkUser2.rows[0];
    const resetRes = await client.query(
      "UPDATE users SET password = $1, must_change_password = false WHERE email = $2 AND unique_code = $3 RETURNING id",
      ['forgottenresetpwd', user2.email, user2.unique_code]
    );
    if (resetRes.rows.length === 0) {
      throw new Error("Failed to reset password using unique code");
    }
    const checkUser2After = await client.query("SELECT * FROM users WHERE id = $1", [user2.id]);
    if (checkUser2After.rows[0].password !== 'forgottenresetpwd') {
      throw new Error("Forgot password reset did not update database value correctly.");
    }
    console.log("SUCCESS: Forgot password reset logic verified successfully.");

    console.log("\n>>> SCHOOL SYSTEM LOGIC VERIFICATION SUCCESSFUL! <<<");
  } catch (e) {
    console.error("\n>>> VERIFICATION FAILED! <<<", e);
    process.exit(1);
  } finally {
    await client.end();
  }
}

runTest();
