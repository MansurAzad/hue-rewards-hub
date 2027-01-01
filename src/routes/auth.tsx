import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/Header";
import { useSession } from "@/lib/use-session";
import { banglaError } from "@/lib/errors";
import { getCaptchaChallenge, getSiteSettings, signUpWithCaptcha } from "@/lib/shop.functions";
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
  const fetchCaptcha = useServerFn(getCaptchaChallenge);
  const doSignUp = useServerFn(signUpWithCaptcha);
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
  // Easy sum captcha instead of email verification (owner decision).
  const [captcha, setCaptcha] = useState<{ a: number; b: number; token: string } | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState("");

  async function loadCaptcha() {
    setCaptchaAnswer("");
    try {
      setCaptcha(await fetchCaptcha());
    } catch {
      setCaptcha(null);
    }
  }

  useEffect(() => {
    if (mode === "signup" && !captcha) void loadCaptcha();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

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
        if (password.length < 8) throw new Error("পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে");
        const { error: err } = await supabase.auth.updateUser({ password });
        if (err) throw err;
        setInfo("পাসওয়ার্ড বদলানো হয়েছে। এখন ড্যাশবোর্ডে যাচ্ছেন...");
        setTimeout(() => navigate({ to: "/dashboard", replace: true }), 800);
      } else if (mode === "signup") {
        if (!/^01[3-9]\d{8}$/.test(phone.trim())) throw new Error("সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)");
        if (password.length < 8) throw new Error("পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে");
        if (!captcha) {
          await loadCaptcha();
          throw new Error("যাচাইয়ের প্রশ্নটি আসেনি। নতুন প্রশ্ন নিয়ে উত্তর দিন।");
        }
        if (!captchaAnswer.trim()) throw new Error("যোগফলের উত্তরটি লিখুন");
        // Server checks the captcha, referral code and duplicate email,
        // then creates the account already confirmed — no email
        // verification link to wait for. Sign in right away.
        await doSignUp({
          data: {
            fullName: fullName.trim(),
            email: email.trim(),
            password,
            phone: phone.trim(),
            referralCode: refCode.trim(),
            captchaToken: captcha.token,
            captchaAnswer: captchaAnswer.trim(),
          },
        });
        const { error: loginErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (loginErr) {
          setInfo("অ্যাকাউন্ট তৈরি হয়েছে! এখন লগইন করুন।");
          switchMode("login");
        } else {
          setInfo("অ্যাকাউন্ট তৈরি হয়েছে! ড্যাশবোর্ডে যাচ্ছেন...");
        }
      } else {
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (err) throw err;
      }
    } catch (err) {
      setError(banglaError(err));
      if (mode === "signup") void loadCaptcha();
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
                ? "নতুন পাসওয়ার্ড দিন (কমপক্ষে ৮ অক্ষর)।"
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

            {mode === "signup" && (
              <div>
                <label htmlFor="captcha-answer" className="mb-1 block text-xs uppercase text-muted-foreground">
                  সহজ যাচাই{captcha ? `: ${toBanglaDigits(captcha.a)} + ${toBanglaDigits(captcha.b)} = কত?` : ""}
                </label>
                <div className="flex gap-2">
                  <input
                    id="captcha-answer"
                    name="captcha-answer"
                    value={captchaAnswer}
                    onChange={(e) => setCaptchaAnswer(e.target.value)}
                    placeholder="যোগফল লিখুন"
                    inputMode="numeric"
                    autoComplete="off"
                    required
                    className="min-h-11 w-full border border-line bg-ink px-3 py-2.5 text-base text-foreground outline-none focus:border-brand"
                  />
                  <button
                    type="button"
                    onClick={() => void loadCaptcha()}
                    className="min-h-11 shrink-0 border border-line px-3 text-sm text-brand"
                  >
                    নতুন প্রশ্ন
                  </button>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  ইমেইল যাচাই লাগবে না — এই ছোট যোগফলটাই যথেষ্ট।
                </p>
              </div>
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

function toBanglaDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]!);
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
