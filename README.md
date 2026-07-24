# Motion Game prototype

A browser-based motion controller that turns a phone's front camera into semantic game input. MediaPipe Pose Landmarker runs on the phone, and only debounced actions plus diagnostics travel over Socket.IO. No video is sent to the server or desktop.

## What is included

- Phone camera capture and mirrored pose-debug skeleton
- Browser-local MediaPipe pose inference with GPU preference, CPU fallback, and adaptive inference rate
- Stable standing/body-scale calibration saved in local storage
- Debounced jump, squat, lean-left, and lean-right gesture state machines
- Room-based Socket.IO pairing, validation, rate limits, ordered actions, reconnects, and latency checks
- Three.js scene and Rapier capsule character with jumping, crouching, and three lanes
- Camera FPS, inference FPS, confidence, latency, current action, and player-state diagnostics
- Keyboard fallback for testing the desktop without a phone

## Requirements

- Node.js 20 or newer
- npm 10 or newer
- Desktop and phone on the same local network
- No phone internet connection required; MediaPipe runtime and model are served locally

Pose inference and model assets run entirely in the browser. Camera frames never leave the phone.

## Run the prototype

```powershell
npm install
npm run dev
```

### Double-click launcher (Windows)

For normal play, no terminal is required:

1. Double-click **`Start Kawan Ceria Sofea.cmd`** in the project folder.
2. The launcher checks Node.js, installs dependencies on the first run, starts all
   three local services, waits until the game is ready, and opens it in the
   default browser.
3. Open the Phone URL shown by the launcher on a phone connected to the same
   Wi-Fi network.
4. When finished, double-click **`Stop Kawan Ceria Sofea.cmd`**.

The services keep running if the small launcher window is closed. Runtime logs
are saved as `.motion-game-launcher.log` and
`.motion-game-launcher-error.log` in the project folder.

The command starts:

- Desktop game: `http://localhost:5183`
- Phone controller: `https://<desktop-lan-ip>:5184`
- Socket.IO relay: `http://localhost:3011`

Find the desktop's LAN address with:

```powershell
ipconfig
```

Open the phone URL using that IPv4 address, for example `https://192.168.1.20:5184`. The phone development server uses a self-signed certificate, so the mobile browser will show a warning the first time. Accept it only for this local development address. HTTPS is required because mobile browsers do not expose camera access to insecure LAN pages.

The Vite applications proxy `/socket.io` to the local relay. This keeps the phone connection on the same HTTPS origin and avoids mixed-content blocking.
The relay intentionally listens on loopback only; phones reach it through the controller's HTTPS Vite proxy.

## Pair and calibrate

1. Open the desktop game. It joins room `MOVE01` automatically.
2. Open the phone controller. It automatically joins room `MOVE01`; use **Reconnect** only after changing the room code or recovering a connection.
3. Select **Start camera** and grant front-camera permission.
4. Place the phone vertically so shoulders, hips, knees, and ankles remain visible.
5. Select **Calibrate** and stand still until the progress bar completes.
6. Jump, squat, or lean from the torso. Return to center after a lean to rearm lane switching.

If the phone is moved, tilted, or placed at a different distance, calibrate again.

## Keyboard fallback

- Left/right arrows: switch lanes
- Space: jump
- Hold `C`: crouch

## Quality checks

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
# or run all type/test/build checks
npm run check
```

Gesture tests use synthetic landmark sequences and cover jump rearming, crouch enter/exit debounce, and lean center rearming.

## Architecture

```text
apps/phone-controller
  camera/       getUserMedia lifecycle and camera FPS
  pose/         MediaPipe loading, inference scheduling, skeleton drawing
  network/      semantic action and telemetry transport

apps/game-client
  game/         Three.js scene and Rapier simulation
  characters/   capsule movement/action mapping
  network/      room pairing and action reception
  ui/           diagnostics HUD

server
  rooms/        one-phone/one-game room ownership
  websocket/    validation, ordering, rate limiting, relay

packages/shared-types
  versioned Socket.IO protocol and runtime validators

packages/gesture-engine
  calibration, pose features, filters, gesture state machines, tests
```

## Gesture behavior

- Measurements are normalized against calibrated shoulder-to-ankle body scale.
- Landmarks use time-aware exponential smoothing.
- Squat uses both hip descent and knee flexion, with separate enter/exit thresholds.
- Jump requires fast upward hip motion and an elevated body, then rearms after landing.
- Lean uses shoulder displacement relative to the hips and fires once per centered-to-lean transition.
- Low-confidence frames cannot produce actions.

Thresholds live in `packages/gesture-engine/src/gesture-engine.ts` and are deliberately isolated from MediaPipe, networking, and game code for device testing and tuning.

## Prototype limitations

- Camera-based jump recognition depends on the phone staying fixed during calibration and play.
- The game is intentionally a placeholder scene; artwork, scoring, enemies, and production deployment are out of scope.
