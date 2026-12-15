import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getSession } from "@/lib/auth";

async function requireAdmin() {
  const session = await getSession();
  if (!session || !["admin", "super_admin"].includes(session.role)) return null;
  return session;
}

// Cari tahun_ajaran berdasarkan nama; buat bila belum ada. Mengembalikan id atau null.
async function resolveTahunAjaran(nama) {
  const teks = (nama || "").trim();
  if (!teks) return null;
  const found = await query("SELECT id FROM tahun_ajaran WHERE nama = ? LIMIT 1", [teks]);
  if (found.length) return found[0].id;
  const ins = await query("INSERT INTO tahun_ajaran (nama) VALUES (?)", [teks]);
  return ins.insertId;
}

// Bentuk nama kelas otomatis dari tingkat + jurusan, mis: 10 + PPLG => "X PPLG".
// Bila nama sudah dipakai kelas lain, tambahkan akhiran angka berikutnya (X PPLG 2, dst).
async function buatNamaKelas(tingkat, jurusanId, kelasId = null) {
  const angka = { "10": "X", "11": "XI", "12": "XII" }[String(tingkat)] || String(tingkat);
  let dasar = angka;
  if (jurusanId) {
    const j = await query("SELECT kode, nama FROM jurusan WHERE id = ? LIMIT 1", [jurusanId]);
    if (j.length) dasar = `${angka} ${j[0].kode || j[0].nama}`;
  }
  const params = kelasId ? [`${dasar}%`, kelasId] : [`${dasar}%`];
  const rows = await query(
    `SELECT nama FROM kelas WHERE nama LIKE ?${kelasId ? " AND id <> ?" : ""}`,
    params
  );
  const terpakai = new Set(rows.map((r) => r.nama));
  if (!terpakai.has(dasar)) return dasar;
  let i = 2;
  while (terpakai.has(`${dasar} ${i}`)) i += 1;
  return `${dasar} ${i}`;
}

// PUT: update kelas
export async function PUT(request, { params }) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
  }
  try {
    const { id } = await params;
    const body = await request.json();
    const { nama, tingkat, jurusan_id, wali_kelas_id, tahun_ajaran } = body;

    if (!tingkat) {
      return NextResponse.json(
        { success: false, message: "Tingkat wajib diisi." },
        { status: 400 }
      );
    }
    // Nama kelas dibentuk otomatis bila tidak dikirim manual dari client.
    const namaFinal = nama && nama.trim() ? nama.trim() : await buatNamaKelas(tingkat, jurusan_id, id);
    const tahunId = await resolveTahunAjaran(tahun_ajaran);
    await query(
      "UPDATE kelas SET nama=?, tingkat=?, jurusan_id=?, wali_kelas_id=?, tahun_ajaran_id=? WHERE id=?",
      [namaFinal, tingkat, jurusan_id || null, wali_kelas_id || null, tahunId, id]
    );
    return NextResponse.json({ success: true, message: "Kelas berhasil diperbarui." });
  } catch (err) {
    console.error("Update kelas error:", err);
    return NextResponse.json({ success: false, message: "Gagal memperbarui kelas." }, { status: 500 });
  }
}

// DELETE: hapus kelas (setelah lepas referensi siswa)
export async function DELETE(request, { params }) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ success: false, message: "Akses ditolak." }, { status: 403 });
  }
  try {
    const { id } = await params;
    await query("UPDATE siswa SET kelas_id = NULL WHERE kelas_id = ?", [id]);
    await query("DELETE FROM kelas WHERE id = ?", [id]);
    return NextResponse.json({ success: true, message: "Kelas berhasil dihapus." });
  } catch (err) {
    console.error("Delete kelas error:", err);
    return NextResponse.json({ success: false, message: "Gagal menghapus kelas." }, { status: 500 });
  }
}
