# Progress It

Progress bars on your desktop, to help you focus on what you do today.

Progress It is a small desktop widget for macOS, Windows and Linux. Each task you work on
becomes a glowing bar on your desktop, sitting above your wallpaper and below your app
windows.

## Features

### Bars

Click **Add new** in the toolbar at the top of your screen, type a task name and choose:

- **Hours** (15 m – 4 h, in steps of 15 m, 45 m to start): every minute of focused work moves the fill along the bar.
- **Times** (1–10): every time you do the task fills one segment.

Press **Add** and the bar lands somewhere free on your desktop. The longer the task, the
longer the bar. Names are up to 30 characters and must be different from bars already on
screen and from your daily tasks. You can have up to 20 tasks, bars and daily tasks together
(see Daily tasks). At the limit **Add new** turns off; hover it to see why.

When a bar is full it glows, says _"&lt;task&gt; is done!"_ and disappears.

### Focus bars (hours bars)

- **Click** an hours bar to start working on it. It shows _"Working on: …"_ and its outline pulses.
- Every **minute** is added to the bar, which fills smoothly from left to right. The bar shows
  your time in hours and minutes, e.g. `0 h 19 m / 1 h 30 m` after 19 minutes.
  Time while the computer sleeps doesn't count.
- **Click** the bar again to stop. Every full minute is already counted, so you can stop
  and come back any time; only the minute in progress (less than 1 minute) is lost.
- Only **one** task can be worked on at a time; the other bars are locked until you stop.

### Times bars

**Click** a times bar to add one time.

### Fixing mistakes

- **Right-click** a times bar to take one segment back. Hours bars have no undo.
- Click **×** on a bar to delete it.

### Daily tasks

Daily tasks are the things you do every day, like a workout or an hour of reading.

- Click **Daily** on a bar to make it a daily task (name, hours or times, and color are saved).
  The button turns yellow. Click it again to remove it from your daily tasks; the bar stays.
- Each morning, click **New day**: daily task bars already on screen are emptied in place
  and missing ones come back, empty and ready to go. Your other bars keep their progress
  (they may move to make room).
- Daily tasks count towards the 20 tasks limit: each daily task takes one place, with its bar
  on screen or not, and each other bar takes one. With 10 daily tasks you can add 10 other bars.
  When the limit is reached, Settings says so, and clicking **Daily** shows a message too.
- **⚙ Settings → Manage daily tasks** lets you rename them, change their length, switch
  between hours and times, add new ones and remove old ones. Names must differ from every bar
  on screen too.
- Changing the name, type or length of a daily task that is on screen replaces its bar with a
  new, empty one in the same color: its progress starts over. Removing a daily task keeps its
  bar as a normal bar.

### Other

- **Clear all** removes every current bar.
- Your bars and daily tasks are saved automatically and come back when the app starts.
- Everything is sized to fit your screen: on a smaller screen the bars, toolbar and menus
  get a bit smaller, on a bigger one a bit bigger.

## Install

Download the file for your system from the
[latest release](https://github.com/KacperK1337/progress-it/releases/latest).

The app isn't code-signed yet, so macOS and Windows warn you the first time you open it.

## Run from source

Alternatively you can clone the repo and run app locally.
You need [Node.js](https://nodejs.org) 26.13.1+ (npm 11.20.0+) and [Rust](https://rustup.rs). On Linux, also
install the [Tauri system dependencies](https://tauri.app/start/prerequisites/#linux).

```sh
git clone https://github.com/KacperK1337/progress-it.git
cd progress-it
npm install
npm run tauri dev     # run the app
```

Useful while developing:

```sh
# General
VITE_MINUTE_MS=1000 npm run tauri dev     # 1-second "minutes" for hours bars

# Frontend
npm run format                            # format with Prettier (format:check only checks)
npm run lint                              # ESLint
npm run check                             # type check
npm test                                  # tests

# Backend
cargo fmt                                 # format (cargo fmt --check only checks)
cargo clippy --all-targets -- -D warnings # lint
cargo test                                # tests
```

Pull requests run the same frontend and backend checks on GitHub.

Data is saved in `tasks.json` in the app data folder, e.g. on macOS
`~/Library/Application Support/com.progressit.widget/`.
