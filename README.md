# ChannelCut

A Firefox add-on (desktop Firefox 142+) that hides videos and Shorts from YouTube channels you choose. It doesn't change anything in your YouTube account.

## Install

1. Download [blocker.xpi from the latest release](https://github.com/pusher6255/channelcut/releases/latest/download/blocker.xpi).
2. In Firefox, open `about:addons`, click the gear, choose **Install Add-on From File…**, and pick the XPI. Allow access to www.youtube.com, then reload any open YouTube tabs.

## Use

- **Block:** click a video's ⋮ menu and choose **Block channel**. In the Shorts player, use the **Block channel** button at the top left of the Short.
- **Unblock:** click the ChannelCut toolbar icon, search for the channel, and click **Unblock**.
- **Sync:** your list follows you to other computers when **Add-ons** is turned on in Firefox Sync settings.

If ChannelCut can't tell for sure which channel a video belongs to, it doesn't offer to block it.

## Releases

Pushing a `v*` tag signs the add-on on AMO and publishes it on GitHub Releases. Firefox then updates installed copies automatically.
