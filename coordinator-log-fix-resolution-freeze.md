# Call Desk Fix — Resolusi Tidak Beku — Coordinator Log (8 Des 2026)

Koordinator: subagent fix Call Desk (parent: Agent L, Web Gigs lane).
Perintah user: "Benerin sekarang" (8 Des 2026 16:05 WIB, via opsi).
Aturan: `~/workspace/ATURAN-KERJA-BUILDER.md`.
Skill: `diagnosing-bugs` (versi tidak tercantum) + `tdd` (versi tidak tercantum) — INDEKS-PUSAT.md.
Deadline fix: sebelum batch harian 9 Des 15:54 WIB dan sebelum submit 12 Des.

## Analisa jenis pekerjaan (langkah 1-3 urutan kerja user)

- Jenis: bug fix determinisme TypeScript/Node — logika resolusi feed, bukan entry visual.
- Karakteristik: resolusi dihitung ulang tiap rebuild dari data live yang berubah;
  sumber kebenaran `data/calls.json` tidak menyimpan resolusi; `build.ts`
  hanya fetch latest NAV per feed (satu reading), jadi "first fresh reading
  at/after horizon" di `resolveCall` praktis = latest NAV saat build.
- Skill/tool yang cocok (dari grep INDEKS-PUSAT.md): `diagnosing-bugs`
  (versi tidak tercantum) untuk akar masalah + nilai kanonik;
  `tdd` (versi tidak tercantum) untuk regression test determinisme.
  Builder sesuai peta tugas->builder: Codex STRICT (kode + verifikasi ketat).

## Temuan terverifikasi parent (dari git diff public/calls.json 95aba75 vs parent)

- resolutionNav batch 6 Des bergeser antar build: NVDAc 133,31469841 ->
  133,31013306; METAc 652,94982634 -> 656,27963107; GOOGLc 287,75355133 ->
  289,21394215; AAPLc tetap 349,69489606. Outcome W/L tetap 1W/3L.
- Nilai rebuild 8 Des ~11:17 (polish UI): AAPLc 349,69489606 / NVDAc
  133,31469841 / METAc 652,94982634 / GOOGLc 287,75355133.
- Nilai batch 8 Des 15:54: AAPLc 349,69489606 / NVDAc 133,31013306 /
  METAc 656,27963107 / GOOGLc 289,21394215.
- Scoreboard: 1W/3L/0P (25%), 3 OPEN (batch 7 Des METAc/NVDAc/GOOGLc DOWN,
  horizon 8 Des 15:54/15:58 WIB).
- Akar masalah (koordinator, dari baca kode): `fetchAllVerifiedNavs()`
  hanya mengembalikan `latestRoundData()` per feed (satu reading), lalu
  `build.ts` memanggil `resolveCall(call, readings)` dengan seri 1 reading.
  `resolveCall` mengambil `freshReadings.find(r => updatedAt >= horizonEnd)`,
  yang dengan 1 reading = latest NAV saat build. Tiap ada update NAV baru,
  resolutionNav ikut bergeser. Nilai kanonik per spesifikasi = first FRESH
  NAV at/after issuedAt+24h, yang hanya bisa ditentukan dari riwayat round
  lengkap tiap feed (bukan latest saja).

## Checklist verifikasi brief §3 ATURAN-KERJA-BUILDER.md (dicatat SEBELUM spawn, 8 Des ~16:05 WIB)

- (a) Referensi top-materi + studi top-10/20: LOLOS (dengan catatan). Ini fix
  kode, bukan entry visual make.fun — tidak ada studi top-10 visual yang
  berlaku. Pola yang dipinjam = spesifikasi resolusi proyek sendiri
  (methodology.html: first FRESH NAV at/after issuedAt+24h) + kode Fase 1/2
  (`src/calls/resolution.ts`, `src/feed/build.ts`, tes 93/93) + temuan
  parent terverifikasi dari git diff (nilai lama vs baru). Keterbatasan
  ini ditulis di brief §scope.
- (b) Referensi visual + path file gambar: N/A — brief ini tidak punya
  referensi visual (fix logika TS, tidak ada gambar baru).
- (c) Builder menerima + membuka gambar referensi: N/A — tidak ada gambar.
- (d) Pembagian builder sesuai peta: LOLOS — Codex STRICT (kode + verifikasi
  ketat), sesuai peta tugas->builder. Bukan default subagent Muse.
- (e) Checklist dicatat sebelum spawn: LOLOS — file ini, 8 Des ~16:05 WIB,
  sebelum spawn builder.
- (f) Keputusan: SEMUA LOLOS / N/A -> brief JALAN, builder boleh di-spawn.

## Spawn

- Builder: Codex STRICT via child subagent (spawn 8 Des ~16:05 WIB).
- Scope: 5 langkah tugas parent (nilai kanonik + freeze/persist + regression
  test + rebuild/publish/verifikasi Pages + tanpa sentuh LLM/live run).
- Builder commit + push (tugas parent langkah 4 memerintahkan publish) +
  verifikasi Pages; koordinator verifikasi independen sesudahnya.
