# TBR Accountability Club

A reading game for the books you already own. Spin a wheel, go on a blind date with a hidden book, redeem a neglected one, and explain your rejections to a tribunal of friends.

Plain HTML, CSS and JavaScript in `public/`, hosted on Vercel. Accounts and data live in Supabase.

## Where things are

- `public/data.js`: the jokes, verdicts, greetings, colours and demo shelf. Start here to change the tone.
- `public/app.js`: the app.
- `supabase/migrations/`: the database tables and privacy rules.
- `build.mjs`: copies `public/` to `dist/` and writes the Supabase settings into `config.js`.

## Settings (Vercel environment variables)

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | The project URL |
| `SUPABASE_PUBLISHABLE_KEY` | The publishable key. It is meant to be public. The build refuses a secret key. |
| `EMAIL_ENABLED` | Optional. Set to `true` once Supabase has its own email sender (custom SMTP), to show "Forgot password". |

Redeploy after changing any of them. Without the first two, the site runs with the demo shelf only.

## Sign-up

Supabase's built-in email sender only delivers to the project's own team. So either turn off **Confirm email** under Authentication > Sign In / Providers > Email, or set up custom SMTP. Until SMTP exists, forgotten passwords have to be reset by whoever runs the Supabase project.

## Privacy

Each person can read only their own rows. Friends see one thing, `club_feed()`, which returns the selections a member chose to share. An undecided blind date stays sealed there too. Draws cannot be deleted or rewritten.

Covers and page counts come from [Open Library](https://openlibrary.org) when someone presses a "find cover" button, which sends it the title and author.

## Checks

`tests/rules.mjs` tries to break the privacy rules on a local Postgres. See the note at the top of the file.
