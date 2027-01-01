-- Referral/generation bonus notifications (360 audit 2027-01-01):
-- when commission lands in a wallet, or is reversed on cancel/return,
-- the earner gets a Bangla notification. Trigger on the ledger row so
-- every path (distribute_commissions, reverse_commissions) is covered.
-- Idempotent: CREATE OR REPLACE + DROP TRIGGER IF EXISTS.

CREATE OR REPLACE FUNCTION public.notify_referral_tx()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.kind = 'referral' and new.amount > 0 then
    insert into public.notifications (user_id, title, body, link)
    values (new.user_id, 'রেফারেল বোনাস পেয়েছেন',
      'লেভেল ' || coalesce(new.level::text, '-') || ' থেকে ৳' || trim(to_char(new.amount, 'FM999999990.00')) || ' আপনার ওয়ালেটে যোগ হয়েছে।',
      '/dashboard');
  elsif new.kind = 'reversal' and new.level is not null and new.amount < 0 then
    insert into public.notifications (user_id, title, body, link)
    values (new.user_id, 'রেফারেল বোনাস ফেরত গেছে',
      'অর্ডার বাতিল/ফেরত হওয়ায় লেভেল ' || new.level::text || '-এর ৳' || trim(to_char(abs(new.amount), 'FM999999990.00')) || ' ওয়ালেট থেকে ফেরত নেওয়া হয়েছে।',
      '/dashboard');
  end if;
  return new;
end;
$function$;
REVOKE ALL ON FUNCTION public.notify_referral_tx() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS wallet_tx_referral_notify ON public.wallet_transactions;
CREATE TRIGGER wallet_tx_referral_notify
  AFTER INSERT ON public.wallet_transactions
  FOR EACH ROW EXECUTE FUNCTION public.notify_referral_tx();
