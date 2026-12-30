import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/Header";
import { useSession } from "@/lib/use-session";
import { banglaError } from "@/lib/errors";
import { checkReferralCode, getSiteSettings } from "@/lib/shop.functions";
import { useQuery } from "@tanstack/react-query";

type Search = { ref?: string; redirect?: string; mode?: string };

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): Search => {
    const out: Search = {};
    if (typeof search["ref"] === "string") out.ref = search["ref"];
    if (typeof search["redirect"] === "string") out.redirect = search["redirect"];
    if (typeof search["mode"] === "string") out.mode = search["mode"];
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

type Mode = "login" | "signup" | "forgot" | "reset";

function AuthPage() {
  const { data: site } = useQuery({ queryKey: ["site-settings"], queryFn: () => getSiteSettings(), staleTime: 0 });
  const registrationOff = site?.["registration_enabled"] === "0";
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { user } = useSession();
  const verifyRef = useServerFn(checkReferralCode);
  const [mode, setMode] = useState<Mode>(
    search.mode === "reset" || search.mode === "signup" || search.mode === "forgot"
      ? search.mode
      : search.ref
        ? "signup"
        : "login",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [refCode, setRefCode] = useState(search.ref ?? "");
  const [refWarning, setRefWarning] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  // Password-recovery links land here with a recovery session. Switch to
  // the "set a new password" form instead of bouncing to the dashboard.
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash.includes("type=recovery")) {
      setMode("reset");
    }
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setMode("reset");
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (user && mode !== "reset") {
      navigate({ to: search.redirect === "checkout" ? "/checkout" : "/dashboard", replace: true });
    }
  }, [user, navigate, search.redirect, mode]);

  function switchMode(next: Mode) {
    setMode(next);
    setError("");
    setInfo("");
    setRefWarning("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setRefWarning("");
    setBusy(true);
    try {
      if (mode === "forgot") {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth?mode=reset`,
        });
        if (err) throw err;
        setInfo("পাসওয়ার্ড বদলানোর লিংক আপনার ইমেইলে পাঠানো হয়েছে। লিংকে ক্লিক করে নতুন পাসওয়ার্ড দিন।");
      } else if (mode === "reset") {
        if (password.length < 6) throw new Error("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে");
        const { error: err } = await supabase.auth.updateUser({ password });
        if (err) throw err;
        setInfo("পাসওয়ার্ড বদলানো হয়েছে। এখন ড্যাশবোর্ডে যাচ্ছেন...");
        setTimeout(() => navigate({ to: "/dashboard", replace: true }), 800);
      } else if (mode === "signup") {
        if (!/^01[3-9]\d{8}$/.test(phone.trim())) throw new Error("সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)");
        if (password.length < 6) throw new Error("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে");
        const code = refCode.trim();
        if (code) {
          // Never let a wrong referral code vanish silently: verify it,
          // block signup on a known-wrong code, warn if it cannot be checked.
          try {
            const res = await verifyRef({ data: { code } });
            if (res.known && !res.valid) {
              throw new Error("রেফারেল কোডটি সঠিক নয়। কোডটি ঠিক করুন, অথবা কোড ছাড়া অ্যাকাউন্ট খুলতে ঘরটি খালি রাখুন।");
            }
            if (!res.known) {
              setRefWarning("রেফারেল কোডটি এখন যাচাই করা যায়নি। কোড ভুল হলে রেফারেল বোনাস পাবেন না — কোডটি মিলিয়ে নিন।");
            }
          } catch (e2) {
            if (e2 instanceof Error && /[\u0980-\u09FF]/.test(e2.message)) throw e2;
            setRefWarning("রেফারেল কোডটি এখন যাচাই করা যায়নি। কোড ভুল হলে রেফারেল বোনাস পাবেন না — কোডটি মিলিয়ে নিন।");
          }
        }
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { full_name: fullName.trim(), phone: phone.trim(), referral_code: code },
          },
        });
        if (err) throw err;
        if (!data.session) setInfo("রেজিস্ট্রেশন সফল! ইমেইলে পাঠানো লিংকে ক্লিক করে অ্যাকাউন্ট নিশ্চিত করুন।");
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (err) throw err;
      }
    } catch (err) {
      setError(banglaError(err));
    } finally {
      setBusy(false);
    }
  }

  const title =
    mode === "login" ? "লগইন" : mode === "signup" ? "রেজিস্টার" : mode === "forgot" ? "পাসওয়ার্ড ভুলে গেছেন" : "নতুন পাসওয়ার্ড";

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-md px-4 py-10 sm:px-5">
        <div className="panel-card p-5 sm:p-6">
          <img src="/images/cartiva-logo.jpg" alt="Cartiva Mart logo" width={128} height={128} className="mx-auto mb-4 size-32 rounded-full bg-white object-contain shadow-sm ring-1 ring-line" />
          <h1 className="font-display text-2xl uppercase text-foreground sm:text-3xl">
            {title} <span className="text-brand">/</span>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === "forgot"
              ? "আপনার ইমেইল দিন, পাসওয়ার্ড বদলানোর লিংক পাঠানো হবে।"
              : mode === "reset"
                ? "নতুন পাসওয়ার্ড দিন (কমপক্ষে ৬ অক্ষর)।"
                : "প্রথম পণ্য ডেলিভারি হলেই আপনার অ্যাকাউন্ট অ্যাক্টিভ হবে।"}
          </p>

          <form onSubmit={submit} className="mt-5 space-y-4">
            {mode === "signup" && (
              <>
                <Field id="full-name" label="পুরো নাম" value={fullName} onChange={setFullName} autoComplete="name" required />
                <Field
                  id="phone"
                  label="মোবাইল নম্বর"
                  value={phone}
                  onChange={setPhone}
                  placeholder="01XXXXXXXXX"
                  autoComplete="tel"
                  inputMode="tel"
                  required
                />
                <Field
                  id="referral-code"
                  label="রেফারেল কোড (থাকলে)"
                  value={refCode}
                  onChange={setRefCode}
                  autoComplete="off"
                />
                {refWarning && <p className="border border-accent/40 bg-accent/10 p-2 text-sm text-accent">{refWarning}</p>}
              </>
            )}
            {mode !== "reset" && (
              <Field
                id="email"
                label="ইমেইল"
                type="email"
                value={email}
                onChange={setEmail}
                autoComplete="email"
                inputMode="email"
                required
              />
            )}
            {mode !== "forgot" && (
              <Field
                id="password"
                label={mode === "reset" ? "নতুন পাসওয়ার্ড" : "পাসওয়ার্ড"}
                type="password"
                value={password}
                onChange={setPassword}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
              />
            )}

            {error && <p className="border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{error}</p>}
            {info && <p className="border border-line bg-ink p-2 text-sm text-accent">{info}</p>}

            <button
              type="submit"
              disabled={busy}
              className="btn-primary w-full py-3 text-base sm:text-lg"
            >
              {busy
                ? "অপেক্ষা করুন..."
                : mode === "login"
                  ? "লগইন করুন"
                  : mode === "signup"
                    ? "অ্যাকাউন্ট খুলুন"
                    : mode === "forgot"
                      ? "লিংক পাঠান"
                      : "পাসওয়ার্ড বদলান"}
            </button>
          </form>

          {mode === "login" && (
            <button onClick={() => switchMode("forgot")} className="mt-2 min-h-11 w-full text-sm text-brand">
              পাসওয়ার্ড ভুলে গেছেন?
            </button>
          )}
          {!(registrationOff && mode === "login") && (
          <button
            onClick={() => switchMode(mode === "login" ? "signup" : "login")}
            className="min-h-11 w-full text-sm text-muted-foreground"
          >
            {mode === "login" ? "নতুন অ্যাকাউন্ট খুলুন" : "আগে থেকেই অ্যাকাউন্ট আছে? লগইন করুন"}
          </button>
          )}
          <Link to="/" className="flex min-h-11 items-center justify-center text-center text-xs uppercase text-brand">
            শপে ফিরে যান
          </Link>
        </div>
      </main>
    </div>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  required,
  autoComplete,
  inputMode,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  required?: boolean;
  autoComplete?: string;
  inputMode?: "tel" | "email" | "numeric" | "text";
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs uppercase text-muted-foreground">
        {label}
      </label>
      <input
        id={id}
        name={id}
        type={type}
        value={value}
        placeholder={placeholder}
        required={required}
        autoComplete={autoComplete}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11 w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
      />
    </div>
  );
}
