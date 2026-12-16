# Video & Photo Editor

A 100% free, privacy-first, browser-based video editor built with React, TypeScript, Tailwind CSS, WebCodecs, Web Audio API, and MediaPipe. All projects and media are stored locally on your device using IndexedDB—no backend or paid APIs required.

**Live:** [https://edit.shafaq.me](https://edit.shafaq.me)

## Features

- **Multi-Project Local Storage:** Create, rename, search, delete, and resume multiple video projects saved locally in `IndexedDB`.
- **Magnetic Multi-Track Timeline:** Text, Blur, Video, Overlay (with main-clip linking), and Audio tracks with trim, split (`Enter`/`S`), duplicate, delete (`Backspace`/`Del`), freeze frame, drag-and-drop media, and pinch/Ctrl-scroll zoom.
- **Speed & Smooth Slow-Mo:** Normal speed (`0.25x–4x`), interactive Speed Curve graph (`0.1x–5x`), and client-side **Smooth Slow-Mo** frame blending.
- **Audio & Beat Sync:** Extract audio from video, import multiple MP3/audio tracks in sequence, master mute, per-clip volume (`0–200%`), fade in/out, noise reduction, and automatic music beat detection.
- **Effects & Smart Tools:** 11 clip transitions (`+` between clips with Apply to All), Color Grading, MediaPipe Face Brightness boost, Chroma Key (green screen), AI Auto Background Removal, Video Stabilization, Shape Blur overlays, Keyframes, and Google Fonts text overlays with animations.
- **Export:** High-quality MP4 (`720p`/`1080p`/`4K`, `30`/`60fps`) via WebCodecs + `mp4-muxer`, Audio-only MP3 (`@breezystack/lamejs`), and full-resolution Frame Photo (`PNG`/`JPEG`).

## Local Development

```bash
git clone https://github.com/Shafaq-codes/edit.git
cd edit
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

## Contributing (Pull Requests Welcome!)

1. **Fork** this repository on GitHub (or create a branch if you have collaborator access).
2. Create a feature branch:
   ```bash
   git checkout -b feature/your-feature-name
   ```
3. Make your changes and verify the build passes:
   ```bash
   npm run build
   ```
4. Commit and push your branch:
   ```bash
   git add .
   git commit -m "Add: brief description of your change"
   git push origin feature/your-feature-name
   ```
5. Open a **Pull Request** against `main`.

## License

This project is open source under the [MIT License](LICENSE).
