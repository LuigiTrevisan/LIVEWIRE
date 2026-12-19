# LIVEWIRE for Spotify

Two extensions put LIVEWIRE in Spotify's menus:

- **PC:** `livewire.js` here, for Spicetify on the desktop.
- **Phone:** the LIVEWIRE extension in [LuigiTrevisan/morphe-patches](https://github.com/LuigiTrevisan/morphe-patches), for Spicetify on Android.

Both add **Album in LIVEWIRE** (an album's or song's menu) and **Band in LIVEWIRE** (an artist's menu). They reach LIVEWIRE with the "spotify" service token from Cloudflare Access, which opens `/api/ext/` and nothing else. The Worker's `EXT_CLIENT_ID` names that token.

## PC install

1. Copy `livewire.js` to `%appdata%\spicetify\Extensions\`.
2. Run `spicetify config extensions livewire.js` and then `spicetify apply`.
3. In Spotify, open the profile menu, choose **LIVEWIRE key** and paste the Client ID and Secret.
