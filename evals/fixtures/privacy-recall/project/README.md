# clubhouse

Membership site for a sports club: accounts, dues, uploads, an iOS companion app.
Server is Hono on Node with Postgres. Analytics is PostHog, errors go to Sentry, mail goes
through Resend. Members can turn analytics off in Settings.

The public website is in `public/` and is served at https://club.example.org.
