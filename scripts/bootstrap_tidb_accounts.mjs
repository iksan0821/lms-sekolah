import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import mysql from "mysql2/promise";

const envPath = path.resolve(".env.tidb.local");
if (!existsSync(envPath)) {
  throw new Error("Buat .env.tidb.local berisi kredensial TiDB terlebih dahulu.");
}

const env = {};
let multilineKey = null;
const envLines = readFileSync(envPath, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
for (const [index, rawLine] of envLines.entries()) {
  const line = rawLine.trim();
  if (!line || (line.startsWith("#") && !multilineKey)) continue;

  const separator = line.indexOf("=");
  if (separator > 0) {
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    env[key] = value.replace(/^["']|["']$/g, "");
    multilineKey =
      key === "DB_CA_CERT" && !env[key].includes("-----END CERTIFICATE-----")
        ? key
        : null;
    continue;
  }

  if (multilineKey === "DB_CA_CERT") {
    env.DB_CA_CERT += `\n${line}`;
    if (line.includes("-----END CERTIFICATE-----")) multilineKey = null;
    continue;
  }

  throw new Error(`Format .env.tidb.local tidak valid pada baris ${index + 1}.`);
}

for (const key of ["DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME"]) {
  if (!env[key]) throw new Error(`Variabel ${key} wajib diisi di .env.tidb.local.`);
}

let ca;
if (env.DB_CA_CERT) {
  ca = env.DB_CA_CERT.replace(/\\n/g, "\n");
  if (!ca.includes("-----BEGIN CERTIFICATE-----")) {
    throw new Error("DB_CA_CERT harus berisi sertifikat PEM lengkap.");
  }
} else if (env.DB_CA_CERT_PATH) {
  const caPath = path.resolve(env.DB_CA_CERT_PATH);
  if (!existsSync(caPath)) throw new Error(`File CA tidak ditemukan: ${caPath}`);
  ca = readFileSync(caPath);
} else {
  throw new Error("Isi DB_CA_CERT atau DB_CA_CERT_PATH wajib di .env.tidb.local.");
}

const accounts = [
  { nama: "Super Administrator", username: "superadmin", role: "super_admin" },
  { nama: "Administrator", username: "admin", role: "admin" },
  { nama: "Kepala Sekolah", username: "kepsek", role: "kepsek" },
  { nama: "Kurikulum", username: "kurikulum", role: "kurikulum" },
];

const connection = await mysql.createConnection({
  host: env.DB_HOST,
  port: Number(env.DB_PORT),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  ssl: {
    ca,
    rejectUnauthorized: true,
  },
});

try {
  await connection.beginTransaction();

  const credentials = [];
  for (const account of accounts) {
    let username = account.username;
    let suffix = 2;
    while (true) {
      const [existingUsers] = await connection.execute(
        "SELECT id FROM users WHERE username = ? LIMIT 1",
        [username]
      );
      if (!existingUsers.length) break;
      username = `${account.username}${suffix++}`;
    }

    const [roles] = await connection.execute("SELECT id FROM roles WHERE slug = ? LIMIT 1", [
      account.role,
    ]);
    if (!roles.length) throw new Error(`Role '${account.role}' belum ada. Impor skema LMS dahulu.`);

    const password = randomBytes(24).toString("hex");
    const hash = await bcrypt.hash(password, 10);
    await connection.execute(
      `INSERT INTO users (nama, username, password, role_id, status)
       VALUES (?, ?, ?, ?, 'aktif')`,
      [account.nama, username, hash, roles[0].id]
    );
    credentials.push({ ...account, username, password });
  }

  await connection.commit();
  console.log("Empat akun berhasil dibuat. Simpan kredensial ini; password tidak bisa dibaca ulang:\n");
  for (const { role, username, password } of credentials) {
    console.log(`${role}\tusername: ${username}\tpassword: ${password}`);
  }
} catch (error) {
  await connection.rollback();
  throw error;
} finally {
  await connection.end();
}
