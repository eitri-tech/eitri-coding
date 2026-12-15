# Device: setup, capture, troubleshooting

app-clone needs one Android device with Google Play: an emulator (reproducible, recommended) or a phone. It talks
to it through `adb` only — no root, no app changes.

## Setup

### adb

```bash
# Ubuntu / Debian
sudo apt install android-sdk-platform-tools     # or the SDK's platform-tools below
# macOS
brew install --cask android-platform-tools
adb version
```

### Emulator with Google Play (recommended)

Needs the Android SDK command-line tools, Java 17+ and hardware acceleration (KVM on Linux:
`ls /dev/kvm`; add the user to the `kvm` group if it is not readable).

```bash
export ANDROID_HOME=$HOME/Android/Sdk
sdkmanager "platform-tools" "emulator" "system-images;android-34;google_apis_playstore;x86_64"
avdmanager create avd -n eitri-clone -k "system-images;android-34;google_apis_playstore;x86_64" -d pixel_7
$ANDROID_HOME/emulator/emulator -avd eitri-clone -no-snapshot-save &
adb wait-for-device
```

- The image **must** be `google_apis_playstore`: plain `google_apis` has no Play Store, so `install` cannot work.
  Apple Silicon: `arm64-v8a` instead of `x86_64`.
- The user signs in to Google Play on the emulator once (open Play Store, add an account). Never ask for the
  password in chat; the user types it on the device.
- Play Store images do not allow `adb root` — app-clone never needs it.

### Physical phone

Settings → About → tap *Build number* 7 times → Developer options → *USB debugging* on. Plug it in and accept the
RSA prompt. `device.mjs doctor` lists it. Wireless: `adb pair <ip:port>` (the pairing code comes from the phone —
the user gives it through a secret prompt, not chat), then `adb connect <ip:port>`.

### Decoders

`node scripts/tools.mjs check` lists them. apktool and jadx download on first use (sha256-pinned) and need Java
17+. hermes-dec runs through `uv` (`uvx`) or `pipx`.

## Normalize and reset

Eitri renders at 375 CSS px wide, and in an Android WebView 1 CSS px = 1 dp. `device.mjs normalize` sets
`wm density` so the screen is 375 dp wide; then the capture, the view tree and the Eitri preview share one unit,
and a 16 dp padding is a 16 px padding. It saves the original density in `~/.cache/eitri-app-clone/` and
`device.mjs reset` restores it — run it at the end, even after a failure. A phone left at the changed density
looks zoomed in.

Apps read the density at launch: normalize **before** opening the app, or force-stop and relaunch it
(`adb shell am force-stop <pkg>`, `device.mjs launch <pkg>`).

## Reaching a screen

1. **App Links.** `device.mjs info <pkg>` → `appLinks` lists the site hosts the app opens. For those,
   `device.mjs open https://store.com/some-product/p --package <pkg>` lands on the same page the site flow would,
   and `capture --url` does it in one step. `opened: false` means the app does not handle that path.
2. **Navigation.** `eitri-device`'s `android.py`: `tap_text "Masculino"`, `scroll_and_tap "Ver tudo"`,
   `type "camiseta"`, `wait_text "resultados"`, `back`.
3. **Before capturing**, dismiss everything that covers the screen: onboarding, location/notification permission
   prompts, cookie banners, "rate this app", login nags. A capture of a dialog is a capture of the dialog.

Logged-in screens (account, orders): the user logs in on the device; never type their credentials from chat.

## What capture does

`device.mjs capture <screen>` takes a screenshot and a `uiautomator` dump, swipes, repeats until the page stops
moving (or `--max-swipes`), and then:

- finds the fixed top and bottom bars (rows identical in every frame) and stitches the scrolling part between
  them into `screenshots/375-fullpage.png`;
- maps every view of every frame onto that page (`ui.json`, boxes in dp on the stitched page);
- cuts sections (`sections/NN.png`, listed in `capture.json` → `sections`: top bar, content blocks, bottom
  fixed area), and keeps the raw `frames/` and `ui/` dumps;
- samples pixels (`pixels`: background and text colors, approximate font size from glyph height, corner radius);
- reads the bottom navigation (`bottom-nav/bar.json` in create-app's format, tab icons cropped);
- names the stack that drew the screen (`stack`: views / compose / react-native / webview / flutter), from
  the view classes and the app stack passed with `--stack`;
- writes `README.md` with warnings.

## Warnings and what to do

| Warning | Meaning | Do |
|---|---|---|
| `FLAG_SECURE` | The app blocks screenshots here (login, checkout, card forms) — the PNG is black | The tree (`ui.json`) still has texts and boxes; take the look from `SOURCES.md`/`tokens.json`, or the site's same page with site-clone |
| WebView covers N% | The screen is web content | Capture its URL with site-clone at 375 px (`android.py webview_url` when the WebView is debuggable; release apps usually are not — then the App Link you opened, or the site's matching page). Rebuild only the native frame around it |
| Frames did not overlap (`gaps`) | A carousel moved between frames or the swipe flung | `--interval 1200`; still seamed → pause the carousel by touching it, or capture with `--no-scroll` in parts |
| More to scroll (`ended: false`) | Hit `--max-swipes` | `--max-swipes 30` (infinite lists: capture the first screens only and say so) |
| Few nodes in the tree | Flutter or a canvas-drawn screen | Normal: measure from `pixels` and the crops |

## Troubleshooting

| Symptom | Fix |
|---|---|
| `doctor`: no device | Emulator not booted (`adb wait-for-device`), USB debugging off, RSA prompt not accepted |
| `doctor`: `playStore: false` | Wrong system image: create the AVD from `google_apis_playstore` |
| `install` times out | Play not signed in, the app is not available in the account's country, or the device is incompatible (ABI / Android version): check the Play page on the device |
| `pull` gives several APKs | Normal: base + splits (`config.xxhdpi`, `config.pt`, `config.arm64_v8a`). `apk.mjs` reads them all |
| `uiautomator dump` fails ("could not get idle state") | The screen animates forever (video, Lottie): pause it, or `capture --no-scroll` and rely on the screenshot |
| Screens look zoomed after the work | `device.mjs reset` |
| Several devices | `--serial <id>` on every command (`adb devices`) |
