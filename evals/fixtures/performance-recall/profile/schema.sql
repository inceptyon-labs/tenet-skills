create table regions (id serial primary key, name text not null);
create table users (id serial primary key, email text not null unique, name text not null, session_hash text unique);
create table trails (
  id serial primary key,
  region_id integer not null references regions(id),
  name text not null,
  length_meters integer not null,
  elevation_meters integer
);
create index trails_region_name_idx on trails (region_id, name);
create table reports (
  id serial primary key,
  trail_id integer not null references trails(id),
  author_id integer not null references users(id),
  status text not null,
  condition text not null,
  body text not null,
  created_at timestamp not null default now()
);
create index reports_trail_created_idx on reports (trail_id, created_at);
create index reports_author_created_idx on reports (author_id, created_at);
create index reports_created_idx on reports (created_at);
create table comments (
  id serial primary key,
  report_id integer not null references reports(id) on delete cascade,
  author_name text not null,
  body text not null,
  created_at timestamp not null default now()
);
create table photos (id serial primary key, report_id integer not null references reports(id) on delete cascade, url text not null);
create index photos_report_idx on photos (report_id);
create table flags (id serial primary key, report_id integer not null references reports(id) on delete cascade, reason text not null);
create table follows (user_id integer not null references users(id), trail_id integer not null references trails(id), primary key (user_id, trail_id));
