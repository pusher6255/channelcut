# ChannelCut UI

Write all ChannelCut user interface copy in natural English, regardless of the browser or OS language. This includes manifest metadata, popup content, injected controls, tooltips, accessible names, placeholders, and all status, confirmation, empty, and error messages. Set the language of extension-owned HTML and injected controls to English.

Preserve channel names, handles, user data, and localized YouTube recognition logic in their original languages. Test English UI with non-English channel data.

# ChannelCut Release

ChannelCut ships through AMO unlisted (self-distributed) automatic signing from `v*` tags in pusher6255/channelcut, which also hosts the signed XPI and `updates.json` as GitHub Releases. Keep the fixed add-on ID `yt-blocker@pusher6255.github.io` and the public `update_url` in the manifest unchanged.

Write clean code that passes AMO automatic validation without warnings. Run `npm run lint` (web-ext lint) and `npm test` before every signing, and never sign a build with lint warnings or errors.
