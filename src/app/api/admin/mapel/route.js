import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession } from "@/lib/auth";

async function requireAdmin() {
  const session = await getSession();
  if (!session || !["admin", "super_admin"].includes(session.role)) return null;
  return session;
}

// GET: daftar mapel
export async function GET() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
  }
  const rows = await query(
    `SELECT m.id, m.kode, m.nama, m.deskripsi,
            (SELECT u.id FROM guru_mapel gm JOIN users u ON u.id = gm.guru_id
              WHERE gm.mapel_id = m.id ORDER BY gm.id LIMIT 1) AS guru_id,
            (SELECT u.nama FROM guru_mapel gm JOIN users u ON u.id = gm.guru_id
              WHERE gm.mapel_id = m.id ORDER BY gm.id LIMIT 1) AS guru
     FROM mata_pelajaran m
     ORDER BY m.nama`
  );
  const guru = await query(
    `SELECT u.id, u.nama FROM users u JOIN roles r ON r.id = u.role_id
     WHERE r.slug = 'guru' ORDER BY u.nama`
  );
  return NextResponse.json({ success: true, data: rows, opsi: { guru } });
}

// POST: tambah mapel
export async function POST(request) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
  }
  try {
    const body = await request.json();
    const { kode, nama, deskripsi, guru_id } = body;

    if (!kode || !nama) {
      return NextResponse.json(
        { success: false, message: "Kode dan nama mapel wajib diisi." },
        { status: 400 }
      );
    }

    const dup = await query("SELECT id FROM mata_pelajaran WHERE kode = ? LIMIT 1", [kode]);
    if (dup.length) {
      return NextResponse.json({ success: false, message: "Kode mapel sudah dipakai." }, { status: 409 });
    }

    const result = await query(
      "INSERT INTO mata_pelajaran (kode, nama, deskripsi) VALUES (?, ?, ?)",
      [kode, nama, deskripsi || null]
    );
    // Simpan guru pengampu di tabel guru_mapel bila dipilih.
    if (guru_id) {
      await query("INSERT INTO guru_mapel (guru_id, mapel_id) VALUES (?, ?)", [guru_id, result.insertId]);
    }
    return NextResponse.json({ success: true, message: "Mata pelajaran berhasil ditambahkan.", id: result.insertId });
  } catch (err) {
    console.error("Create mapel error:", err);
    return NextResponse.json({ success: false, message: "Gagal menambah mata pelajaran." }, { status: 500 });
  }
}
