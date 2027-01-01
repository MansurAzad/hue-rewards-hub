-- Username (owner decision 2027-01-01): unique login name, shown in
-- dashboard/profile/admin. Existing users backfilled from email prefix.
alter table public.profiles add column if not exists username text;

do $$
declare r record; base text; cand text; n int;
begin
  for r in select id, email from public.profiles where username is null or username='' loop
    base := lower(regexp_replace(split_part(coalesce(r.email,''),'@',1),'[^a-z0-9_]','','g'));
    if length(base) < 3 then base := 'user' || substr(md5(r.id::text),1,6); end if;
    base := substr(base,1,20);
    cand := base; n := 1;
    while exists (select 1 from public.profiles where lower(username)=cand and id<>r.id) loop
      n := n+1; cand := substr(base,1,17) || n::text;
    end loop;
    update public.profiles set username=cand where id=r.id;
  end loop;
end $$;

create unique index if not exists profiles_username_unique on public.profiles (lower(username)) where username is not null and username<>'';

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  ref_code text := upper(trim(coalesce(NEW.raw_user_meta_data ->> 'referral_code','')));
  referrer uuid; new_code text; tries int := 0;
  uname text := lower(trim(coalesce(NEW.raw_user_meta_data ->> 'username','')));
  base text; n int := 1;
begin
  if ref_code <> '' then
    select id into referrer from public.profiles where upper(referral_code)=ref_code and id<>NEW.id limit 1;
  end if;
  loop
    new_code := upper(substr(md5(NEW.id::text || clock_timestamp()::text || tries::text),1,7));
    exit when not exists (select 1 from public.profiles where referral_code=new_code);
    tries := tries+1;
  end loop;
  if uname !~ '^[a-z0-9_]{3,20}$' then
    uname := lower(regexp_replace(split_part(coalesce(NEW.email,''),'@',1),'[^a-z0-9_]','','g'));
    if length(uname) < 3 then uname := 'user' || substr(md5(NEW.id::text),1,6); end if;
    uname := substr(uname,1,20);
  end if;
  base := uname;
  while exists (select 1 from public.profiles where lower(username)=uname) loop
    n := n+1; uname := substr(base,1,17) || n::text;
  end loop;
  insert into public.profiles (id, full_name, phone, email, referral_code, referred_by, username)
  values (NEW.id, coalesce(NEW.raw_user_meta_data->>'full_name',''),
    coalesce(NEW.raw_user_meta_data->>'phone',''), coalesce(NEW.email,''),
    new_code, referrer, uname)
  on conflict (id) do nothing;
  insert into public.user_roles (user_id, role) values (NEW.id,'user'::public.app_role)
  on conflict (user_id, role) do nothing;
  return NEW;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
