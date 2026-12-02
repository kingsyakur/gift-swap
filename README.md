# Gift Swap

An online White Elephant party for 2–8 people. Bring an imaginary gift, wrap it, and take turns opening or stealing. A gift freezes after its third steal. If yours gets stolen, you go again, but you cannot steal it right back.

## Run locally

Use Node 24 and Netlify CLI 27.17.0 or later.

```sh
nvm use
npm ci
npm run build
netlify dev --offline
```

Visit http://localhost:8890. Leave Netlify Dev running for the smoke test:

```sh
npm run typecheck
npm test
node scripts/netlify-smoke.mjs
```

The smoke test completes a real swap and writes a record to whichever Blobs store it targets. It defaults to the local sandbox.

## Play

Start a room and send the invite link or code, or use **Open second player** for another tab. Everyone wraps a gift before the host can start. Choose **Swap with the elves** to fill the table with four Netlify Server-controlled players. That room can also accept a friend before it starts.

Wrap a gift with a title, paper, and charm. You can add a description or an HTTPS picture link. Once the pile is empty, every player gets a downloadable PNG of their final gift, with native share or copy where supported.

## Netlify architecture

Netlify Server owns shuffled turns, the unopened pile, steal rules, reactions, and the elves’ decisions. WebSockets push state to every player. A seat token restores in-progress state after a dropped socket; the shutdown hook closes sockets with 1012. If the instance has been replaced, the client explains that the room is gone. Run the app on a single-instance Free or Personal plan; active tables are deliberately in memory.

Netlify Blobs stores aggregate swap, steal and freeze counts and public gift titles and charms. Titles are only published if the player opts in; player names, descriptions, and images are never written to the Gift Wall.

## Submission copy

- **Name:** Gift Swap
- **Theme:** Gifting / Gifting or games

Wrap something weird. Steal something wonderful. Gift Swap brings White Elephant online for up to eight players. Pick a paper and charm, send your invite, and take turns opening a mystery parcel or stealing an opened gift. A stolen player gets another turn, but the third steal freezes that gift for good. React live and take home a shareable card showing what you ended up with. No guests? Four elves will fill your table and play to win.

Netlify Server runs both the live tables and the elves. Its WebSockets synchronize every reveal, steal, reaction and reconnect, while Netlify Blobs keeps the public Gift Wall and swap stats after the server goes idle.
