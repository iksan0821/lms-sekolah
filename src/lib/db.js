import mysql from "mysql2/promise";

const isProduction = process.env.NODE_ENV === "production";
const requiredEnv = ["DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME"];
const missingEnv = requiredEnv.filter((key) => !process.env[key]);
if (isProduction && missingEnv.length) {
  throw new Error(`Missing database environment variables: ${missingEnv.join(", ")}`);
}

const ca = process.env.DB_CA_CERT?.replace(/\\n/g, "\n");
if (isProduction && !ca) {
  throw new Error("DB_CA_CERT is required in production for the TiDB TLS connection.");
}

// Gunakan global agar tidak membuat pool baru setiap hot-reload di mode dev.
let pool = global._mysqlPool;

if (!pool) {
  pool = mysql.createPool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "lms_sekolah",
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true,
    ...(ca ? { ssl: { ca, rejectUnauthorized: true } } : {}),
  });
  global._mysqlPool = pool;
}

/**
 * Helper query. Gunakan parameterized query (?) untuk mencegah SQL Injection.
 * @param {string} sql
 * @param {Array} params
 */
export async function query(sql, params = []) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

export default pool;
