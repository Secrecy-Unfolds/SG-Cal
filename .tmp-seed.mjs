import { readFileSync } from "fs";
import pg from "pg";
const env = Object.fromEntries(readFileSync(".env.development.local","utf8").split("\n").filter(l=>l.includes("=")).map(l=>{const i=l.indexOf("=");return [l.slice(0,i).trim(), l.slice(i+1).trim()]}));
const pool = new pg.Pool({ connectionString: env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const mode = process.argv[2];
if (mode === "seed") {
  const cust = (await pool.query(`INSERT INTO customers (name) VALUES ('ZZ Dash Customer') RETURNING id`)).rows[0].id;
  const rows = [["SO-TEST-1","draft",[[2,100]]],["SO-TEST-2","confirmed",[[1,250]]],["SO-TEST-3","invoiced",[[3,80]]]];
  for (const [num, status, lines] of rows) {
    const id = (await pool.query(`INSERT INTO sales_orders (order_number, customer_id, status, currency) VALUES ($1,$2,$3,'OMR') RETURNING id`, [num, cust, status])).rows[0].id;
    for (const [q,p] of lines) await pool.query(`INSERT INTO sales_order_items (order_id, description, quantity, unit_price, line_amount) VALUES ($1,'Test line',$2,$3,$2*$3)`, [id,q,p]);
  }
  console.log("seeded", cust);
} else {
  await pool.query(`DELETE FROM sales_orders WHERE order_number LIKE 'SO-TEST-%'`);
  await pool.query(`DELETE FROM customers WHERE name = 'ZZ Dash Customer' AND NOT EXISTS (SELECT 1 FROM sales_orders s WHERE s.customer_id = customers.id)`);
  console.log("removed", (await pool.query(`SELECT count(*)::int n FROM sales_orders`)).rows[0].n, "orders left");
}
await pool.end();
