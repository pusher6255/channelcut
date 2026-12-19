# UI

- All UI text in English.
- Keep channel names, user data and YouTube locale matching as-is; test with non-English channels.

# Release

- `v*` tag → AMO unlisted signing → XPI + `updates.json` on this repo's Releases.
- Never change add-on ID `yt-blocker@pusher6255.github.io` or `update_url`.
- `npm run lint` and `npm test` must pass with zero warnings before signing.
