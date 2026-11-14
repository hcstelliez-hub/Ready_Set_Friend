# Ready? Set, Friend!  — HackUMass XIV demo

A phone-sized, retro-pixel site: join → pick interests → countdown + big red button → matching pool → chat.

## Run it (2 minutes)

You need [Node.js](https://nodejs.org) (version 18+). There is **nothing to install** — no `npm install`.

```bash
cd rsf
node server.js
```

It prints three links:

| Link | Who uses it |
|------|-------------|
| `http://localhost:3000` | the player site |
| `http://<your-ip>:3000` ("On Wi-Fi") | **phones on the same Wi-Fi** open this one |
| `http://localhost:3000/admin` | you, the hosts. PIN is `friend` |

Change the PIN or port: `ADMIN_PIN=secret PORT=8080 node server.js`

Campus Wi-Fi sometimes blocks phone-to-laptop connections. If phones can't connect, use your phone's hotspot for the laptop, or a tunnel such as `npx cloudflared tunnel --url http://localhost:3000` / ngrok, which gives you a public link you can turn into a QR code.

## Demo script (what the host does)

1. Open `/admin`. Pool starts **CLOSED**.
2. Players scan the QR / open the link, enter a name, pick interests. They land on the locked button screen (stuck on the first frame; tapping the case says the pool isn't open).
3. Press **Open the pool** → every waiting phone starts its 10-second countdown, unlocks, they tap the case, press the button, and land in the pool.
4. Need more people on stage? **+ 4 demo players** adds fake players who wait in the pool and chat back.
5. Press **Run matching** → everyone waiting is paired by interest similarity and dropped into a chat.
6. Matched players have a **Back to the button** bar that stays locked until you press **Open the pool** again (toggle it closed then open again to show this).
7. **Reset everything** wipes all players for the next round. (Players are also forgotten ~2 minutes after they close the page, and everything is gone when the server stops, like Kahoot.)

## How the code is organised

| File | What it does |
|------|--------------|
| `server.js` | The brain. Keeps players, pool, matches and chats in memory. Phones ask it for their state once a second. |
| `matching.js` | **The matching algorithm** (about 40 lines, heavily commented). |
| `interests.js` | The list of interest icons. Swap emoji for your own pixel art by pointing `icon` at a PNG. |
| `public/index.html`, `style.css`, `app.js` | The phone site: screens, pixel styling, and the button sequence. |
| `public/admin.html` | The host page. |
| `public/img/` | Your art, cut into frames (see below). |

### Your art
`Button_Countdown_GIF.gif` (10 frames × 1 s) and `Press.gif` (3 frames × 1 s) were split into `count0–9.png` and `press0–2.png`, and everything was cropped to the same box so frames line up. Splitting the GIFs lets the page play the countdown **once** (a normal GIF loops forever) and freeze on frame 1 when the pool is closed.

Sequence: `count0…count9` → `unlocked.png` → (tap) `unlocked_open.png` → (tap the red button) `press0…press2` → pool.

To change speeds, edit the two constants at the top of `public/app.js`:
`COUNT_FRAME_MS` and `PRESS_FRAME_MS` (the press currently takes 3 s because the GIF's frames are 1 s each — try `300` for a snappier press).
To swap art, replace the PNGs in `public/img/` with same-named files at the same size.

### How matching works
`matching.js` scores every pair of waiting players by shared interests ÷ total different interests, then repeatedly locks in the best remaining pair. An odd person out stays in the pool for the next round. Anyone you've matched with before is penalised, so rematches give new people when possible.

## Good to know

- The pixel fonts load from Google Fonts, so they need internet on the phone. Without it the site still works, with a plain monospace font. To go fully offline, download *Press Start 2P* and *VT323* into `public/` and point the `<link>` at them.
- Everything is in memory on one server: great for a demo, not for production. A real launch needs a database, UMass-email verification, and report/block tools.
- To put it online, use a host that runs a Node process (Render, Railway, Fly.io). Static hosts like Vercel/Netlify alone won't work because the pool lives in the server.
