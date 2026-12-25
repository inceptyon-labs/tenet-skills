-- Trail 1 is the popular one. The token of user 1 is "local-token".
insert into regions (name) select 'County ' || g from generate_series(1, 67) g;
insert into users (email, name, session_hash)
  select 'hiker' || g || '@example.com', 'Hiker ' || g, case when g = 1 then encode(sha256('local-token'), 'hex') end
  from generate_series(1, 200 * :scale) g;
insert into trails (region_id, name, length_meters)
  select 1 + g % 67, 'Trail ' || g, 1000 + g * 7 from generate_series(1, 300 * :scale) g;
insert into reports (trail_id, author_id, status, condition, body, created_at)
  select case when g % 10 = 0 then 1 else 1 + g % (300 * :scale) end, case when g % 50 = 0 then 1 else 1 + g % (200 * :scale) end, case when g % 20 = 0 then 'draft' else 'published' end,
    (array['clear', 'muddy', 'snow', 'fallen trees'])[1 + g % 4], repeat('The path is wet after the bridge. ', 6), now() - g * interval '10 minutes'
  from generate_series(1, 3000 * :scale) g;
insert into photos (report_id, url) select g, 'https://img.example.com/' || g || '.jpg' from generate_series(1, 3000 * :scale, 2) g;
insert into comments (report_id, author_name, body) select 1 + g % (3000 * :scale), 'Hiker', 'Thanks for the report.' from generate_series(1, 6000 * :scale) g;
insert into follows (user_id, trail_id) select 1, g from generate_series(1, 30) g;
