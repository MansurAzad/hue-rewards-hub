// Raw Supabase / server error messages are in English. Map the common ones
// to plain Bangla so customers never see a raw English error. Unknown
// messages that already contain Bangla pass through unchanged; anything
// else falls back to a generic Bangla message.
const MAP: [RegExp, string][] = [
  [/invalid login credentials/i, "ইমেইল বা পাসওয়ার্ড ভুল। আবার চেষ্টা করুন।"],
  [/email not confirmed/i, "ইমেইল নিশ্চিত করা হয়নি। ইমেইলে পাঠানো লিংকে ক্লিক করে অ্যাকাউন্ট নিশ্চিত করুন।"],
  [/user already registered|already been registered/i, "এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা আছে। লগইন করুন।"],
  [/password should be at least|password is too short/i, "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।"],
  [/new password should be different/i, "নতুন পাসওয়ার্ড পুরোনো পাসওয়ার্ডের থেকে আলাদা হতে হবে।"],
  [/current password|invalid.*password/i, "বর্তমান পাসওয়ার্ড ভুল।"],
  [/rate limit|too many requests|over_email_send_rate_limit/i, "অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।"],
  [/otp.*expired|token.*expired|link.*expired|expired.*link/i, "লিংকটির মেয়াদ শেষ। আবার নতুন লিংক পাঠান।"],
  [/unable to validate email|invalid email|email address.*invalid/i, "সঠিক ইমেইল ঠিকানা দিন।"],
  [/signups? (are )?not allowed|signup.*disabled/i, "পেজটি পুরনো হয়ে গেছে। পেজটি refresh করে আবার অ্যাকাউন্ট খুলুন।"],
  [/network|failed to fetch|fetch failed/i, "ইন্টারনেট সংযোগে সমস্যা হয়েছে। সংযোগ দেখে আবার চেষ্টা করুন।"],
  [/jwt|session.*expired|not authenticated|unauthorized/i, "লগইনের মেয়াদ শেষ। আবার লগইন করুন।"],
  [/duplicate key|already exists/i, "এই তথ্য আগেই সংরক্ষিত আছে।"],
  [/foreign key|violates/i, "তথ্যটি সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।"],
  [/permission denied|row-level security|rls/i, "এই কাজের অনুমতি নেই।"],
  [/coupon/i, "কুপনটি সঠিক নয় বা মেয়াদ শেষ।"],
  [/insufficient|not enough/i, "পর্যাপ্ত ব্যালেন্স/স্টক নেই।"],
  [/out of stock|stock/i, "পণ্যটির স্টক শেষ।"],
];

export function banglaError(err: unknown, fallback = "সমস্যা হয়েছে। আবার চেষ্টা করুন।"): string {
  const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (!msg) return fallback;
  // Already Bangla (our own server messages) — show as-is.
  if (/[\u0980-\u09FF]/.test(msg)) return msg;
  for (const [re, bn] of MAP) {
    if (re.test(msg)) return bn;
  }
  return fallback;
}
