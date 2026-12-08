# Transpo

> Transpose YouTube music by semitones without changing tempo, and estimate its musical key.

Transpo is a Chrome extension for changing the pitch of YouTube audio in real time while aiming to preserve playback tempo. It also estimates the musical key of the current track. Key detection is a heuristic estimate, not chord transcription or ground truth; results vary with audio quality, the analyzed passage, and harmonic complexity. See [Key Detection](docs/KEY_DETECTION.md) for the methodology and limitations.

## Features

- Capture audio from a YouTube watch page after the user enables capture.
- Shift pitch from `-12` to `+12` semitones with a switch, slider, or step buttons.
- Preserve the intended playback tempo while pitch shifting with SoundTouch.
- Estimate the track key from 45 seconds of audio and show analysis progress.
- Stop or restart key analysis, and inspect additional candidates when available.
- Track YouTube video changes and discard analysis associated with the previous video.
- View the original and transposed keys, confidence level, and analysis status.
- Configure GitHub and Facebook contact links in `src/contact-links.json`.


## Requirements

- Google Chrome with Manifest V3 support.
- Node.js and npm.

## Install for Development

Install dependencies and build the extension:

```sh
npm install
npm run build
```

Load the unpacked extension in Chrome:

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked** and choose the generated `dist` directory.
4. Open a YouTube watch page and launch Transpo from the Chrome toolbar.

After changing source files, run the build again and click **Reload** on the extension card. Load `dist`, not the repository root.

On Windows PowerShell, use `npm.cmd` if the execution policy blocks `npm`.

> `npm run dev` previews the popup as a regular web page. It does not provide Chrome extension APIs, so test extension behavior using the built extension loaded in Chrome.

## Usage

1. Open a YouTube video at a `youtube.com/watch` URL.
2. Open the Transpo popup and select **Enable YouTube audio**.
3. Use the **Transpose** switch to enable or bypass pitch shifting. Adjust pitch with the slider or `+`/`-` buttons; **Reset** returns the shift to `0` semitones.
4. Key analysis starts while audio capture is active. Wait for the 45-second analysis to finish, or select **Stop analysis**. Use **Analyze key again** to start a new analysis.
5. Open Settings to access the contact links. Set full URLs, including `https://`, in `src/contact-links.json`.

During capture, Transpo temporarily mutes the source tab to prevent duplicate playback and routes the processed audio through the extension. When capture stops, it restores the tab's previous mute state.

## Key Detection

The detector samples audio once per second, maps frequency energy to 12 pitch classes, then compares the accumulated chroma with 24 major/minor key profiles. It also considers bass energy, triad evidence, and consistency across recent time windows. Results are published after 45 seconds; sparse or ambiguous audio may produce no key or a low-confidence estimate.

The detector reads audio before the pitch shifter, so changing the transpose amount does not change the original-key estimate. For algorithm details and known limitations, see [docs/KEY_DETECTION.md](docs/KEY_DETECTION.md).

## Permissions and Data

The extension's host access is limited to `https://www.youtube.com/*`.

| Permission | Purpose |
| --- | --- |
| `tabCapture` | Capture tab audio after the user starts capture. |
| `offscreen` | Run the Web Audio pipeline outside the popup. |
| `activeTab`, `tabs` | Identify the active YouTube tab and manage its mute state during capture. |
| `storage` | Store pitch preferences, YouTube track metadata, and capture state in Chrome storage. |

Audio analysis and pitch processing run locally with the Web Audio API and a SoundTouch worklet. The extension does not upload audio to a server. Track metadata and extension state are stored in Chrome storage for communication between the popup, service worker, and offscreen document.

## Architecture

```text
YouTube content script
  -> detects the current video ID/title and reports track changes

Popup (React)
  -> controls capture, pitch shifting, and key analysis

Background service worker
  -> manages the capture lifecycle, tab mute state, and offscreen document

Offscreen document
  -> captured MediaStream -> Web Audio analyser -> key estimation
                          -> SoundTouch worklet -> audio output
```

## Project Structure

```text
src/
  App.tsx                    Popup UI and interactions
  popup.css                  Popup styles
  background/index.ts        Service worker and capture lifecycle
  content/youtube.ts         YouTube video tracking
  offscreen/index.ts         Audio capture, pitch processing, and key analysis
  shared/types/messages.ts   Messages shared between extension contexts
  shared/utils/key.ts        Key estimation and candidate ranking
  shared/utils/pitch.ts      Semitone utilities
  contact-links.json         GitHub and Facebook URLs for Settings
public/
  manifest.json              Chrome Extension Manifest V3
  icons/                     SVG source and PNG extension icons
docs/
  KEY_DETECTION.md           Key detection methodology and limitations
```

## Development Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite to preview the popup UI. |
| `npm run build` | Type-check and build the extension into `dist`. |
| `npm run lint` | Run ESLint on `src`. |
| `npm test` | Run unit tests with Vitest. |
| `npm run preview` | Preview the Vite build; does not emulate Chrome APIs. |

Run the checks before sharing changes:

```sh
npm run build
npm run lint
npm test
```

## Chrome Web Store Release

1. Increment `version` in `public/manifest.json` for each release.
2. Run `npm run build`.
3. Zip the **contents** of `dist` so that `manifest.json` is at the root of the archive.
4. Upload the ZIP in the [Chrome Developer Dashboard](https://chrome.google.com/webstore/devconsole), complete the store listing and privacy disclosures, then submit it for review.

Choose Public, Unlisted, or Private visibility in the dashboard's distribution settings. All visibility options are subject to Chrome Web Store review.

