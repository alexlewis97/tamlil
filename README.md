# HaKaldan

HaKaldan (הקלדן, "The Typist") is a static transcription site. Hebrew is the default interface. English is a persisted toggle. Audio is decoded and transcribed in the browser with [TinyASR](https://github.com/dkaraush/tinyasr). Speaker labels come from NVIDIA Nemotron 3 Diarization, also in the browser.

Nothing is uploaded. After the first visit, the model files stay in the browser cache.

This project is not affiliated with Telegram or NVIDIA.

## Architecture

The site is a Vite + React app with no application server.

- `src/App.tsx` owns the recorder, transcript, and export UI.
- `src/engine/session.ts` boots TinyASR WASM workers, language packs, and TinyLID.
- `public/workers/asr-worker.js` and `public/workers/lid-worker.js` are the TinyASR runtime.
- `src/workers/diar.worker.ts` runs Nemotron diarization with ONNX Runtime Web.
- Live recording uses the q4 graph in `low_latency` mode. That path keeps the Arrival-Order Speaker Cache and FIFO encoder state across chunks. It is true streaming state, not a bag of independent windows linked later by embeddings.
- After recording stops, the live pass drops any audio it has not scored yet and an offline int8 pass re-runs diarization on the full clip. The refined labels replace the live ones. Live labels stay on screen while that pass runs. On a 4-core run of the 5-minute three-speaker clip, live labeling found two speakers and the refine pass found the third.
- `public/sw.js` caches the shell and the model files. Cross-origin isolation headers are required so the WASM runtime can use threads.

The theoretical live input latency is 1,040 ms: a 9-frame chunk plus 4 look-ahead frames, at 80 ms per encoder frame.

## What the repository contains

Every runtime file the browser needs is in this tree:

- TinyASR WASM, including the Relaxed SIMD build and the plain SIMD fallback
- Silero VAD, TinyLID, and TinyPar
- Hebrew (`he.tzf.gz`) and English/Russian/Ukrainian (`en-ru-uk.tzf.gz`)
- Nemotron q4 and int8 ONNX graphs and weights
- ONNX Runtime WASM
- Rubik and Inter

The two large weight files are stored as `*.partN` pieces so every committed file stays under 50 MB. `npm run fetch-assets` joins those pieces and copies the ONNX Runtime files from `node_modules`. It does not download anything.

Hebrew published TinyASR error rates are 20.3% WER / 9.5% CER on FLEURS and 16.9% WER / 5.5% CER on Common Voice 17. English is 7.8% / 3.4% on FLEURS and 13.5% / 6.6% on Common Voice 17.

## Develop

```bash
npm ci
npm run fetch-assets
npm run dev
```

```bash
npm test
npm run lint
npm run build
npm run preview
```

The preview server, `vercel.json`, and the nginx config send the cross-origin isolation headers that the WASM runtime expects.

`npm run e2e` drives a local preview with Puppeteer. Set `BASE` to point it at another origin. The sample clips live outside the repo; the script expects `/tmp/samples`.

## Offline / air-gapped build

The model files are already in the repository. The remaining network dependency is npm.

On a connected machine:

```bash
npm ci
node scripts/pack-npm-cache.mjs
```

Copy `vendor/npm-cache.tar.gz` with the repository. On the air-gapped machine:

```bash
mkdir -p vendor
tar -xzf vendor/npm-cache.tar.gz -C vendor
npm ci --offline --cache vendor/npm-cache
npm run build
```

You can also copy a populated `node_modules` directory if the machines share an OS and CPU architecture.

`node scripts/fetch-assets.mjs --download` refreshes the vendored models from their upstream hosts. Do not use that flag in an air-gapped build.

## On-prem static serving

```bash
docker build -t hakaldan .
docker run --rm -p 8080:8080 hakaldan
```

The image builds the site and serves `dist` with nginx on port 8080, including COOP, COEP, and CORP headers. `deploy/nginx.conf` is the same config if you prefer to run nginx yourself.

## Deploy to Vercel

```bash
npm ci
npm run build
npx vercel --prod
```

Vercel runs `npm run build`. The production `dist` directory is about 216 MB. Vercel rejects any single uploaded file over 100 MB. The build splits every file over 90 MiB into 60 MiB parts named `file.part0`, `file.part1`, and so on. The diarization loader fetches those parts and joins them before the model starts. A file that was not split is still loaded directly.

Keep `vercel.json` so the isolation headers are applied.

## Speaker diarization

Speaker separation is on by default. Speakers are numbered from the first voice, labeled on each turn, can be renamed, and are written into SRT, VTT, Markdown, and plain text. If separation fails, the transcript stays and the page shows the error.

Live labels use the streaming cache above. The refine pass uses the wider offline chunk and FIFO settings from `config.json`. See [BENCHMARK.md](BENCHMARK.md).

## Benchmarks

Measured on a 4-core Linux VM in headless Chrome, serving the production build. A 10 min 14 s Hebrew interview took 100 s wall time on 4 cores and 260 s on 1 core. Diarization is the long pole. Details are in [BENCHMARK.md](BENCHMARK.md).

## Licenses

See [NOTICE](NOTICE).

- TinyASR engine and models: Apache-2.0
- Silero VAD: MIT
- Nemotron 3 Diarization weights: OpenMDW-1.1
- Browser diarization pipeline: MIT
- ONNX Runtime: MIT
- Rubik and Inter: SIL Open Font License 1.1

Keep those notices with any redistribution of the model files.
