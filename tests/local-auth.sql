create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role authenticator login noinherit; grant anon,authenticated,service_role to authenticator;
create schema auth; grant usage on schema auth,public to anon,authenticated;
create table auth.users(id uuid primary key default gen_random_uuid(),email text unique,pw text,raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claims',true)::jsonb->>'sub','')::uuid$$;
