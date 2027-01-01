import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Header, Footer } from "@/components/Header";
import { ErrorRetry, SkeletonRows } from "@/components/QueryState";
import { banglaError } from "@/lib/errors";
import {
  getDashboard,
  updateProfile,
  listAddresses,
  saveAddress,
  deleteAddress,
} from "@/lib/account.functions";
import { supabase } from "@/integrations/supabase/client";
import { taka } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "আমার প্রোফাইল — Cartiva Mart" },
      { name: "description", content: "নাম, মোবাইল, ছবি ও ডেলিভারি ঠিকানা হালনাগাদ করুন এবং পাসওয়ার্ড বদলান।" },
      { property: "og:title", content: "আমার প্রোফাইল — Cartiva Mart" },
      { property: "og:description", content: "প্রোফাইল ও ঠিকানা ব্যবস্থাপনা।" },
    ],
  }),
  component: ProfilePage,
});

type AddressDraft = {
  id?: string;
  label: string;
  full_name: string;
  phone: string;
  address: string;
  city: string;
  is_inside_dhaka: boolean;
  is_default: boolean;
};

const EMPTY_ADDRESS: AddressDraft = {
  label: "বাসা",
  full_name: "",
  phone: "",
  address: "",
  city: "",
  is_inside_dhaka: true,
  is_default: false,
};

function ProfilePage() {
  const fetchDashboard = useServerFn(getDashboard);
  const fetchAddresses = useServerFn(listAddresses);
  const saveProfileFn = useServerFn(updateProfile);
  const saveAddressFn = useServerFn(saveAddress);
  const deleteAddressFn = useServerFn(deleteAddress);
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["dashboard"], queryFn: () => fetchDashboard(), staleTime: 30_000 });
  const { data: addresses, isError: addressesError, refetch: refetchAddresses } = useQuery({ queryKey: ["addresses"], queryFn: () => fetchAddresses(), staleTime: 30_000 });

  const [form, setForm] = useState<{ full_name: string; phone: string; avatar_url: string } | null>(null);
  const [pMsg, setPMsg] = useState("");
  const [pErr, setPErr] = useState("");

  const [draft, setDraft] = useState<AddressDraft | null>(null);
  const [aErr, setAErr] = useState("");

  const [pw, setPw] = useState({ current: "", next: "" });
  const [pwMsg, setPwMsg] = useState("");
  const [pwErr, setPwErr] = useState("");

  const profile = data?.profile;
  const current =
    form ?? {
      full_name: profile?.full_name ?? "",
      phone: profile?.phone ?? "",
      avatar_url: profile?.avatar_url ?? "",
    };

  async function submitProfile(e: React.FormEvent) {
    e.preventDefault();
    setPMsg("");
    setPErr("");
    try {
      await saveProfileFn({ data: current });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
      setPMsg("প্রোফাইল সংরক্ষণ হয়েছে।");
    } catch (e2) {
      setPErr(banglaError(e2));
    }
  }

  async function submitAddress(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setAErr("");
    try {
      await saveAddressFn({ data: draft });
      setDraft(null);
      await qc.invalidateQueries({ queryKey: ["addresses"] });
    } catch (e2) {
      setAErr(banglaError(e2));
    }
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg("");
    setPwErr("");
    if (pw.next.length < 6) {
      setPwErr("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে");
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: pw.next, ...({ current_password: pw.current } as object) });
    if (error) setPwErr(banglaError(error));
    else {
      setPwMsg("পাসওয়ার্ড পরিবর্তন হয়েছে।");
      setPw({ current: "", next: "" });
    }
  }

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-8 sm:px-5">
        <h1 className="font-display text-2xl uppercase text-foreground sm:text-3xl">
          আমার প্রোফাইল <span className="min-h-11 px-2 text-brand">/</span>
        </h1>

        {isError ? (
          <ErrorRetry onRetry={() => void refetch()} />
        ) : isLoading ? (
          <SkeletonRows />
        ) : (
          <>
            <section className="panel-card p-4 sm:p-6">
              <div className="flex flex-wrap items-center gap-4">
                <img
                  src={current.avatar_url || "/icons/cartiva-192.png"}
                  alt="প্রোফাইল ছবি"
                  width={128}
                  height={128}
                  loading="lazy"
                  className="size-16 border border-line object-cover"
                />
                <div>
                  <p className="font-display text-xl text-foreground">{profile?.full_name || "নামহীন"}</p>
                  <p className="text-sm text-muted-foreground">{profile?.email}</p>
                  <p className="text-xs text-muted-foreground">
                    Username: <span className="font-bold text-brand">@{profile?.username}</span> · আমার User ID / রেফারেল ID: <span className="min-h-11 px-2 font-bold tracking-widest text-brand">{profile?.referral_code}</span> · ওয়ালেট:{" "}
                    <span className="text-accent">{taka(profile?.wallet_balance)}</span>
                  </p>
                </div>
              </div>

              <form onSubmit={submitProfile} className="mt-5 grid gap-4 md:grid-cols-2">
                <Field label="নাম" value={current.full_name} onChange={(v) => setForm({ ...current, full_name: v })} />
                <Field
                  label="মোবাইল নম্বর"
                  value={current.phone}
                  onChange={(v) => setForm({ ...current, phone: v })}
                  placeholder="01XXXXXXXXX"
                />
                <div className="md:col-span-2">
                  <Field
                    label="প্রোফাইল ছবির লিংক"
                    value={current.avatar_url}
                    onChange={(v) => setForm({ ...current, avatar_url: v })}
                    placeholder="https://..."
                  />
                </div>
                <div className="md:col-span-2">
                  {pErr && <p className="text-sm text-destructive">{pErr}</p>}
                  {pMsg && <p className="text-sm text-accent">{pMsg}</p>}
                  <button className="clip-diag mt-2 bg-brand px-6 py-2.5 font-display font-bold text-primary-foreground">
                    সংরক্ষণ করুন
                  </button>
                </div>
              </form>
            </section>

            <section className="panel-card p-4 sm:p-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="font-display uppercase text-muted-foreground">সংরক্ষিত ঠিকানা</p>
                <button
                  onClick={() =>
                    setDraft({
                      ...EMPTY_ADDRESS,
                      full_name: profile?.full_name ?? "",
                      phone: profile?.phone ?? "",
                    })
                  }
                  className="border border-line px-3 py-1.5 min-h-11 text-sm text-foreground hover:border-brand"
                >
                  + নতুন ঠিকানা
                </button>
              </div>

              {draft && (
                <form onSubmit={submitAddress} className="mb-5 grid gap-3 border-b border-line pb-5 md:grid-cols-2">
                  <Field label="লেবেল" value={draft.label} onChange={(v) => setDraft({ ...draft, label: v })} />
                  <Field label="নাম" value={draft.full_name} onChange={(v) => setDraft({ ...draft, full_name: v })} />
                  <Field label="মোবাইল" value={draft.phone} onChange={(v) => setDraft({ ...draft, phone: v })} />
                  <Field label="শহর/এলাকা" value={draft.city} onChange={(v) => setDraft({ ...draft, city: v })} />
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-xs uppercase text-muted-foreground">
                      সম্পূর্ণ ঠিকানা
                    </label>
                    <textarea
                      rows={2}
                      value={draft.address}
                      onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                      className="w-full resize-none border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={draft.is_inside_dhaka}
                      onChange={(e) => setDraft({ ...draft, is_inside_dhaka: e.target.checked })}
                    />
                    ঢাকার ভেতরে
                  </label>
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={draft.is_default}
                      onChange={(e) => setDraft({ ...draft, is_default: e.target.checked })}
                    />
                    ডিফল্ট ঠিকানা
                  </label>
                  {aErr && <p className="text-sm text-destructive md:col-span-2">{aErr}</p>}
                  <div className="flex gap-2 md:col-span-2">
                    <button className="clip-diag bg-brand px-4 py-2 font-display text-sm font-bold text-primary-foreground">
                      সংরক্ষণ
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraft(null)}
                      className="border border-line px-4 py-2 text-sm text-foreground"
                    >
                      বাতিল
                    </button>
                  </div>
                </form>
              )}

              {addressesError ? (
                <ErrorRetry onRetry={() => void refetchAddresses()} message="ঠিকানা লোড করা যায়নি।" />
              ) : (addresses ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">কোনো ঠিকানা সংরক্ষিত নেই।</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {(addresses ?? []).map((a) => (
                    <div key={a.id} className="min-w-0 rounded-2xl border border-line bg-ink p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="min-w-0 break-words font-display text-foreground">
                          {a.label} {a.is_default && <span className="text-xs text-accent">· ডিফল্ট</span>}
                        </p>
                        <div className="flex shrink-0 gap-1 text-sm">
                          <button
                            onClick={() =>
                              setDraft({
                                id: a.id,
                                label: a.label,
                                full_name: a.full_name,
                                phone: a.phone,
                                address: a.address,
                                city: a.city,
                                is_inside_dhaka: a.is_inside_dhaka,
                                is_default: a.is_default,
                              })
                            }
                            className="min-h-11 px-2 text-brand"
                          >
                            এডিট
                          </button>
                          <button
                            onClick={async () => {
                              await deleteAddressFn({ data: { id: a.id } });
                              await qc.invalidateQueries({ queryKey: ["addresses"] });
                            }}
                            className="min-h-11 px-2 text-destructive"
                          >
                            মুছুন
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {a.full_name} · {a.phone}
                      </p>
                      <p className="text-sm text-muted-foreground">{a.address}</p>
                      <p className="text-xs text-muted-foreground">
                        {a.is_inside_dhaka ? "ঢাকার ভেতরে" : "ঢাকার বাইরে"}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="panel-card p-4 sm:p-6">
              <p className="font-display uppercase text-muted-foreground">পাসওয়ার্ড পরিবর্তন</p>
              <form onSubmit={submitPassword} className="mt-3 grid gap-3 md:grid-cols-2">
                <Field
                  label="বর্তমান পাসওয়ার্ড"
                  type="password"
                  value={pw.current}
                  onChange={(v) => setPw({ ...pw, current: v })}
                />
                <Field
                  label="নতুন পাসওয়ার্ড"
                  type="password"
                  value={pw.next}
                  onChange={(v) => setPw({ ...pw, next: v })}
                />
                <div className="md:col-span-2">
                  {pwErr && <p className="text-sm text-destructive">{pwErr}</p>}
                  {pwMsg && <p className="text-sm text-accent">{pwMsg}</p>}
                  <button className="mt-2 min-h-11 w-full border border-line px-6 py-2.5 font-display text-foreground hover:border-brand sm:w-auto">
                    পাসওয়ার্ড বদলান
                  </button>
                </div>
              </form>
            </section>
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs uppercase text-muted-foreground">
        {label}
      </label>
      <input
        id={id}
        type={type}
        autoComplete={type === "password" ? "new-password" : label.includes("মোবাইল") ? "tel" : undefined}
        inputMode={label.includes("মোবাইল") ? "tel" : undefined}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11 w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
      />
    </div>
  );
}
