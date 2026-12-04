// Konfigurasi publik untuk browser. Anon key Supabase memang aman dibagikan:
// aksesnya dibatasi Row Level Security (hanya boleh membaca tabel `rooms`).
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY;
  res.status(200).json(
    url && anon
      ? { mode: "supabase", supabaseUrl: url, supabaseAnonKey: anon, ai: !!process.env.ANTHROPIC_API_KEY }
      : { mode: "dev", ai: !!process.env.ANTHROPIC_API_KEY }
  );
}
