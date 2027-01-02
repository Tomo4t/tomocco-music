# Tomocco Music relay

Brings your devices together wherever they are, so your phone, Mac and PC can see and work each other's music.
It runs on Cloudflare's free plan.

**What it can see:** that some devices are connected, their internet addresses, and when and how much they send.
**What it can't see:** songs, names, accounts. All of that is locked on your device with a key that only your linked devices have.
It keeps the newest locked message of each device for 30 days, so you can go on with the music of one that's switched off.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Tomo4t/tomocco-music/tree/device-sync/relay)

Tests: `node scripts/linktest.mjs` and `node scripts/synctest.mjs` in the folder above.
