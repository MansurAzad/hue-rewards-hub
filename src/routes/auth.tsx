import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/Header";
import { useSession } from "@/lib/use-session";

type Search = { ref?: string; redirect?: string };

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): Search => {
    const out: Search = {};
    if (typeof search["ref"] === "string") out.ref = search["ref"];
    if (typeof search["redirect"] === "string") out.redirect = search["redirect"];
    return out;
  },
  head: () => ({
    meta: [
      { title: "লগইন ও রেজিস্ট্রেশন — Cartiva Mart" },
      { name: "description", content: "অ্যাকাউন্ট খুলুন বা লগইন করুন, রেফারেল কোড দিয়ে টিমে যুক্ত হোন।" },
      { property: "og:title", content: "লগইন ও রেজিস্ট্রেশন — Cartiva Mart" },
      { property: "og:description", content: "অ্যাকাউন্ট খুলে রেফারেল আয় শুরু করুন।" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { user } = useSession();
  const [mode, setMode] = useState<"login" | "signup">(search.ref ? "signup" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [refCode, setRefCode] = useState(search.ref ?? "");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) navigate({ to: search.redirect === "checkout" ? "/checkout" : "/dashboard", replace: true });
  }, [user, navigate, search.redirect]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setBusy(true);
    try {
      if (mode === "signup") {
        if (!/^01[3-9]\d{8}$/.test(phone.trim())) throw new Error("সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)");
        if (password.length < 6) throw new Error("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে");
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { full_name: fullName.trim(), phone: phone.trim(), referral_code: refCode.trim() },
          },
        });
        if (err) throw err;
        if (!data.session) setInfo("রেজিস্ট্রেশন সফল! ইমেইলে পাঠানো লিংকে ক্লিক করে অ্যাকাউন্ট নিশ্চিত করুন।");
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (err) throw err;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "সমস্যা হয়েছে");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-md px-5 py-10">
        <div className="panel-card p-6">
          <h1 className="-skew-x-3 font-display text-3xl uppercase text-foreground">
            {mode === "login" ? "লগইন" : "রেজিস্টার"} <span className="text-brand">/</span>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            প্রথম পণ্য ডেলিভারি হলেই আপনার অ্যাকাউন্ট অ্যাক্টিভ হবে।
          </p>

          <form onSubmit={submit} className="mt-5 space-y-4">
            {mode === "signup" && (
              <>
                <Field label="পুরো নাম" value={fullName} onChange={setFullName} required />
                <Field label="মোবাইল নম্বর" value={phone} onChange={setPhone} placeholder="01XXXXXXXXX" required />
                <Field label="রেফারেল কোড (থাকলে)" value={refCode} onChange={setRefCode} />
              </>
            )}
            <Field label="ইমেইল" type="email" value={email} onChange={setEmail} required />
            <Field label="পাসওয়ার্ড" type="password" value={password} onChange={setPassword} required />

            {error && <p className="border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{error}</p>}
            {info && <p className="border border-line bg-ink p-2 text-sm text-accent">{info}</p>}

            <button
              type="submit"
              disabled={busy}
              className="clip-diag w-full -skew-x-6 bg-brand py-3 font-display text-lg font-bold text-primary-foreground disabled:opacity-60"
            >
              {busy ? "অপেক্ষা করুন..." : mode === "login" ? "লগইন করুন" : "অ্যাকাউন্ট খুলুন"}
            </button>
          </form>

          <button
            onClick={() => {
              setMode(mode === "login" ? "signup" : "login");
              setError("");
            }}
            className="mt-4 w-full text-sm text-muted-foreground"
          >
            {mode === "login" ? "নতুন অ্যাকাউন্ট খুলুন" : "আগে থেকেই অ্যাকাউন্ট আছে? লগইন করুন"}
          </button>
          <Link to="/" className="mt-3 block text-center text-xs uppercase tracking-wide text-brand">
            শপে ফিরে যান
          </Link>
        </div>
      </main>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <div>
      <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">{label}</label>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        required={required}
        onChange={(e) => onChange(e.target.value)}
        className="w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
      />
    </div>
  );
}
