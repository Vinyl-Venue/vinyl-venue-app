-- Applied to the live project as migrations 'blocking_public_shelf_account_deletion' and 'erase_user_data_delete_threads'.
-- ============ BLOCKING ============
create table if not exists public.blocks (
  blocker_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
create policy "Read own blocks" on public.blocks for select using (blocker_id = auth.uid());
create policy "Add own blocks" on public.blocks for insert with check (blocker_id = auth.uid());
create policy "Remove own blocks" on public.blocks for delete using (blocker_id = auth.uid());

create or replace function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;
revoke all on function public.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated;

-- everyone I should not see, and everyone who blocked me (so neither side sees the other)
create or replace function public.hidden_user_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select blocked_id from public.blocks where blocker_id = auth.uid()
  union
  select blocker_id from public.blocks where blocked_id = auth.uid();
$$;
revoke all on function public.hidden_user_ids() from public, anon;
grant execute on function public.hidden_user_ids() to authenticated;

create or replace function public.block_user(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if p_id = auth.uid() then raise exception 'You cannot block yourself'; end if;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), p_id) on conflict do nothing;
  delete from public.follows
    where (follower_id = auth.uid() and following_id = p_id) or (follower_id = p_id and following_id = auth.uid());
end $$;
revoke all on function public.block_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;

-- server-side enforcement: no messages, trade offers or follows between blocked people
drop policy if exists "Users can send messages" on public.messages;
create policy "Users can send messages" on public.messages for insert
  with check (auth.uid() = sender_id and not public.is_blocked_between(sender_id, recipient_id));
drop policy if exists "Offerer can propose a trade" on public.trade_offers;
create policy "Offerer can propose a trade" on public.trade_offers for insert
  with check (offerer_id = auth.uid() and not public.is_blocked_between(offerer_id, seller_id));
drop policy if exists "Users can create their own follows" on public.follows;
create policy "Users can create their own follows" on public.follows for insert
  with check (auth.uid() = follower_id and not public.is_blocked_between(follower_id, following_id));

-- ============ PUBLIC SHELF ============
alter table public.profiles add column if not exists shelf_public boolean not null default false;

create or replace function public.public_shelf(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare prof record; result jsonb;
begin
  select id, display_name, avatar_url, bio, band_name, created_at, shelf_public into prof from public.profiles where id = p_user;
  if not found or not prof.shelf_public then return null; end if;
  select jsonb_build_object(
    'profile', jsonb_build_object('id', prof.id, 'display_name', prof.display_name, 'avatar_url', prof.avatar_url,
                                  'bio', prof.bio, 'band_name', prof.band_name, 'since', prof.created_at),
    'albums', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'title', a.title, 'artist', a.artist, 'year', a.year, 'genre', a.genre, 'image_url', a.image_url,
        'label', a.label, 'country', a.pressing_country, 'pressing_year', a.pressing_year, 'format', a.format,
        'vinyl_color', a.vinyl_color, 'special_tags', a.special_tags) order by a.created_at desc)
      from (select * from public.albums where user_id = p_user and is_in_collection is distinct from false
            order by created_at desc limit 1000) a), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function public.public_shelf(uuid) from public;
grant execute on function public.public_shelf(uuid) to anon, authenticated;

-- ============ ACCOUNT DELETION ============
create or replace function public.account_blockers(p_uid uuid) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare r text[] := '{}'; n int;
begin
  select count(*) into n from public.orders where (buyer_id = p_uid or seller_id = p_uid) and status <> 'cancelled';
  if n > 0 then r := r || format('You have %s order%s on record. Orders are kept for both parties'' records, so an account with order history has to be closed with our help.', n, case when n=1 then '' else 's' end); end if;
  select count(*) into n from public.trade_offers where (offerer_id = p_uid or seller_id = p_uid) and status = 'pending';
  if n > 0 then r := r || format('%s trade offer%s still waiting for an answer. Answer or withdraw them first.', n, case when n=1 then ' is' else 's are' end); end if;
  select count(*) into n from public.listings l where l.user_id = p_uid and l.status = 'active' and l.listing_type = 'auction'
    and exists (select 1 from public.bids b where b.listing_id = l.id);
  if n > 0 then r := r || format('%s of your auctions has bids and is still running. Let it end first.', n); end if;
  select count(distinct b.listing_id) into n from public.bids b join public.listings l on l.id = b.listing_id
    where b.bidder_id = p_uid and l.status = 'active' and l.listing_type = 'auction';
  if n > 0 then r := r || format('You have bids on %s running auction%s. Wait for %s to end.', n, case when n=1 then '' else 's' end, case when n=1 then 'it' else 'them' end); end if;
  if exists (select 1 from public.admins where user_id = p_uid) and (select count(*) from public.admins) = 1 then
    r := r || 'You are the only admin. Make someone else an admin first.';
  end if;
  return r;
end $$;
revoke all on function public.account_blockers(uuid) from public, anon, authenticated;
grant execute on function public.account_blockers(uuid) to service_role;

create or replace function public.erase_user_data(p_uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare blockers text[]; my_listings bigint[];
begin
  blockers := public.account_blockers(p_uid);
  if array_length(blockers, 1) > 0 then
    raise exception 'ACCOUNT_BLOCKED: %', array_to_string(blockers, ' | ');
  end if;
  select coalesce(array_agg(id), '{}') into my_listings from public.listings where user_id = p_uid;

  delete from public.reviews where reviewer_id = p_uid or seller_id = p_uid or listing_id = any(my_listings);
  delete from public.bids where bidder_id = p_uid or listing_id = any(my_listings);
  delete from public.auction_reminders_sent where listing_id = any(my_listings);
  delete from public.notifications where listing_id = any(my_listings);
  delete from public.trade_offers where offerer_id = p_uid or seller_id = p_uid or listing_id = any(my_listings);
  delete from public.orders where buyer_id = p_uid or seller_id = p_uid or listing_id = any(my_listings);
  update public.listings set buyer_id = null where buyer_id = p_uid;
  update public.album_events set counterparty_id = null where counterparty_id = p_uid;
  delete from public.album_events where user_id = p_uid;
  delete from public.copy_claims where user_id = p_uid;
  delete from public.listing_lifecycle where seller_id = p_uid;
  delete from public.listings where user_id = p_uid;
  -- the user's forum posts, and any replies under their topics, go together
  with recursive t as (
    select id from public.board_posts where user_id = p_uid
    union
    select bp.id from public.board_posts bp join t on bp.parent_post_id = t.id
  )
  delete from public.board_posts where id in (select id from t);
  delete from public.albums where user_id = p_uid;
end $$;
revoke all on function public.erase_user_data(uuid) from public, anon, authenticated;
grant execute on function public.erase_user_data(uuid) to service_role;
