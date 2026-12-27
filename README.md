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
| `ANTHROPIC_API_KEY` | Optional. Turns on reading covers and shelves from photos, and suggesting genre, moods and themes. Mark it Sensitive. It stays on the server and must never be in this repository. |
| `PHOTO_AI_MODEL` | Optional. The Claude model that reads photos. Default `claude-opus-5-6`; `claude-haiku-5-5` costs far less and may misread more spines. |
| `DETAILS_AI_MODEL` | Optional. The Claude model that suggests genre, subgenre, moods and themes. Default `claude-opus-5-6`. |

Redeploy after changing any of them. Without the first two, the site runs with the demo shelf only.

## Sign-up

Supabase's built-in email sender only delivers to the project's own team. So either turn off **Confirm email** under Authentication > Sign In / Providers > Email, or set up custom SMTP. Until SMTP exists, forgotten passwords have to be reset by whoever runs the Supabase project.

## Privacy

Each person can read only their own rows. Friends see one thing, `club_feed()`, which returns the selections a member chose to share. An undecided blind date stays sealed there too. Draws cannot be deleted or rewritten.

## Finding book details

- `api/books.js` looks up a title or ISBN in [Open Library](https://openlibrary.org), then Apple Books if Open Library has nothing. Fields neither one knows stay blank.
- `api/cover.js` passes covers through this site, because Open Library sends many of them on to archive.org, which some networks block.
- Barcodes in photos are read on the reader's own device. Photos with no barcode go to `api/photo.js`, which asks Claude for the titles. The site does not keep them. Each person gets 20 of those a day and the whole site 60, set in `claim_photo_read()`.
- `api/details.js` suggests genre, subgenre, moods and themes. It finds the book's published description and subjects itself, sends only those to Claude, and drops any suggestion whose supporting quote is not in that text. It fills blanks only. 100 books a day each and 300 for the site, set in `claim_tag_read()`.

## Checks

`tests/rules.mjs` tries to break the privacy rules on a local Postgres. See the note at the top of the file.
