import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/Header";
import { useSession } from "@/lib/use-session";
import { banglaError } from "@/lib/errors";
import { checkReferralCode, checkUsername, getCaptchaChallenge, getSiteSettings, resolveLoginEmail, signUpWithCaptcha } from "@/lib/shop.functions";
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
  const checkRef = useServerFn(checkReferralCode);
  const checkUser = useServerFn(checkUsername);
  const resolveLogin = useServerFn(resolveLoginEmail);
  const [username, setUsername] = useState("");
  const [usernameStatus, setUsernameStatus] = useState("");
  const [refStatus, setRefStatus] = useState("");
  const [newUserId, setNewUserId] = useState("");
  const [idCopied, setIdCopied] = useState(false);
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

  useEffect(() => {
    const u = username.trim().toLowerCase();
    if (mode !== "signup" || !u) { setUsernameStatus(""); return; }
    if (!/^[a-z0-9_]{3,20}$/.test(u)) { setUsernameStatus("✗ শুধু ছোট হাতের অক্ষর, সংখ্যা ও _ , ৩–২০ অক্ষর।"); return; }
    const t = setTimeout(() => {
      void checkUser({ data: { username: u } }).then((r) => {
        if (!r.known) setUsernameStatus("");
        else setUsernameStatus(r.taken ? "✗ এই Username আগেই নেওয়া হয়েছে।" : "✓ এই Username পাওয়া যাচ্ছে।");
      }).catch(() => setUsernameStatus(""));
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, mode]);

  // Live referral ID check: tell the customer whose team they join,
  // or warn in Bangla before they submit a wrong code.
  useEffect(() => {
    const code = refCode.trim();
    if (mode !== "signup" || !code) { setRefStatus(""); return; }
    const t = setTimeout(() => {
      void checkRef({ data: { code } }).then((r) => {
        if (!r.known) setRefStatus("");
        else if (r.valid) setRefStatus(`✓ সঠিক রেফারেল ID${r.referrerName ? ` — ${r.referrerName}-এর টিমে যুক্ত হবেন` : ""}।`);
        else setRefStatus("✗ এই রেফারেল ID পাওয়া যায়নি। ঠিক করুন, অথবা ঘরটি খালি রাখুন।");
      }).catch(() => setRefStatus(""));
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refCode, mode]);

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
    if (user && mode !== "reset" && !newUserId) {
      navigate({ to: search.redirect === "checkout" ? "/checkout" : "/dashboard", replace: true });
    }
  }, [user, navigate, search.redirect, mode, newUserId]);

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
        if (!/^[a-z0-9_]{3,20}$/.test(username.trim().toLowerCase()))
          throw new Error("Username শুধু ছোট হাতের অক্ষর, সংখ্যা ও _ দিয়ে ৩–২০ অক্ষরের হবে");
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
            username: username.trim().toLowerCase(),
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
          // Show the new customer their own User ID (referral code)
          // clearly before entering the dashboard.
          const { data: me } = await supabase.auth.getUser();
          const { data: prof } = me?.user
            ? await supabase.from("profiles").select("referral_code").eq("id", me.user.id).maybeSingle()
            : { data: null };
          if (prof?.referral_code) setNewUserId(prof.referral_code);
          setInfo("অ্যাকাউন্ট তৈরি হয়েছে!");
        }
      } else {
        const loginId = email.trim();
        const resolved = loginId.includes("@") ? loginId : (await resolveLogin({ data: { login: loginId } })).email;
        if (!resolved) throw new Error("এই Username পাওয়া যায়নি। ঠিক করে আবার চেষ্টা করুন।");
        const { error: err } = await supabase.auth.signInWithPassword({ email: resolved, password });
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
                <div>
                  <Field id="username" label="Username" value={username} onChange={(v) => setUsername(v.toLowerCase())} placeholder="যেমন: nazim123" autoComplete="username" required />
                  <p className="mt-1 text-xs text-muted-foreground">ছোট হাতের ইংরেজি অক্ষর, সংখ্যা ও _ দিয়ে ৩–২০ অক্ষর। Login-এ email-এর বদলে এই Username দিয়েও ঢুকতে পারবেন।</p>
                  {usernameStatus && <p className={`mt-1 border p-2 text-sm ${usernameStatus.startsWith("✓") ? "border-accent/40 bg-accent/10 text-accent" : "border-destructive/40 bg-destructive/10 text-destructive"}`}>{usernameStatus}</p>}
                </div>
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
                  label="রেফারেন্স / রেফারেল ID (থাকলে)"
                  value={refCode}
                  onChange={setRefCode}
                  autoComplete="off"
                />
                {refStatus && <p className={`border p-2 text-sm ${refStatus.startsWith("✓") ? "border-accent/40 bg-accent/10 text-accent" : "border-destructive/40 bg-destructive/10 text-destructive"}`}>{refStatus}</p>}
                {refWarning && <p className="border border-accent/40 bg-accent/10 p-2 text-sm text-accent">{refWarning}</p>}
              </>
            )}
            {mode !== "reset" && (
              <Field
                id="email"
                label={mode === "login" ? "ইমেইল বা Username" : "ইমেইল"}
                type={mode === "login" ? "text" : "email"}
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

            {newUserId && (
              <div className="border border-accent/50 bg-accent/10 p-3 text-center">
                <p className="text-sm text-muted-foreground">আপনার User ID (রেফারেল ID)</p>
                <p className="font-display text-3xl font-bold tracking-widest text-brand">{newUserId}</p>
                <p className="mt-1 text-xs text-muted-foreground">এই ID দিয়ে অন্যরা আপনার টিমে যুক্ত হতে পারবে।</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(newUserId); setIdCopied(true); } catch { setIdCopied(false); } }} className="min-h-11 flex-1 border border-line px-3 text-sm text-brand">
                    {idCopied ? "✓ কপি হয়েছে" : "ID কপি করুন"}
                  </button>
                  <button type="button" onClick={() => navigate({ to: "/dashboard", replace: true })} className="btn-primary min-h-11 flex-1 px-3 text-sm">
                    ড্যাশবোর্ডে যান
                  </button>
                </div>
              </div>
            )}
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
