# HaKaldan

HaKaldan (הקלדן) is a static, bilingual transcription site. Hebrew is the default interface. English is a persisted toggle. Audio is decoded and transcribed in the browser with [TinyASR](https://github.com/dkaraush/tinyasr). Speaker labels come from NVIDIA Nemotron 3 Diarization, also in the browser.

Nothing is uploaded. After the first visit, the model files stay in the browser cache.

This project is not affiliated with Telegram.

## What this build hosts

The default site includes:

- TinyASR WASM, including the Relaxed SIMD build and the plain SIMD fallback
- Silero VAD, TinyLID, and TinyPar
- Hebrew (`he.tzf.gz`) and English/Russian/Ukrainian (`en-ru-uk.tzf.gz`)
- Quantized Nemotron 3 Diarization ONNX and the ONNX Runtime WASM files it loads

TinyASR itself covers 75 languages. The other packs are about 1.3 GB together, which is larger than a Vercel CLI upload. `npm run fetch-assets -- --all` downloads them, but this site only offers Hebrew, English, Russian, and Ukrainian unless you also wire those packs into the language picker.

Hebrew is supported. Published TinyASR error rates for Hebrew are 20.3% WER / 9.5% CER on FLEURS and 16.9% WER / 5.5% CER on Common Voice 17. English is 7.8% / 3.4% on FLEURS and 13.5% / 6.6% on Common Voice 17.

## Develop

```bash
npm install
npm run fetch-assets
npm run dev
```

`fetch-assets` copies files from a local TinyASR checkout when one is present, and otherwise downloads them. The diarization weights come from `onnx-community/Nemotron-3-Diarization-ONNX`.

```bash
npm test
npm run build
npm run preview
```

The preview server and `vercel.json` send the cross-origin isolation headers that the WASM runtime expects.

## Deploy to Vercel

Build on a machine that can download the model files, then deploy the repository. Vercel runs `npm run build`, and that script fetches the assets if they are missing.

```bash
npm install
npm run build
npx vercel --prod
```

The production `dist` directory with the default packs and diarization model is about 216 MB. Vercel rejects any single uploaded file over 100 MB. The build splits every file over 90 MiB into 60 MiB parts named `file.part0`, `file.part1`, and so on. The diarization loader fetches those parts and joins them with `Blob` before the model starts. A file that was not split is still loaded directly, which is what the dev server serves.

A ready-made static build can also be uploaded as-is. Put `vercel.json` next to `index.html` so the isolation headers are applied.

## Speaker diarization

The requested model exists: [nvidia/Nemotron-3-Diarization](https://huggingface.co/nvidia/Nemotron-3-Diarization), released under OpenMDW-1.1. A browser ONNX export exists at [onnx-community/Nemotron-3-Diarization-ONNX](https://huggingface.co/onnx-community/Nemotron-3-Diarization-ONNX). This site vendors the quantized graph and runs it with ONNX Runtime Web. The streaming feature pipeline is the MIT browser port from `khawjaahmad/nemotron-diarization-web`.

Speaker separation is on by default and can be switched off. Speakers are numbered from the first voice, labeled on each turn, can be renamed, and are written into SRT, VTT, Markdown, and plain text. If separation fails, the transcript stays and the page shows the error. See [BENCHMARK.md](BENCHMARK.md).

## Licenses

- TinyASR engine and models: Apache-2.0. See `LICENSE.tinyasr`.
- Silero VAD: MIT.
- Nemotron 3 Diarization weights: OpenMDW-1.1. The license text is shipped at `licenses/OpenMDW-1.1.txt`.
- Browser diarization pipeline: MIT. See `LICENSE.nemotron-web`.

Keep those notices with any redistribution of the model files.
