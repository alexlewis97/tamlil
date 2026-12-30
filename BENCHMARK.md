# Benchmark

Measured in headless Chrome 157 on this Linux VM (4 cores), serving the production build from localhost. Each run used a fresh browser profile. Realtime factor is audio duration divided by inference time. A factor above 1 means faster than realtime.

Clips:

- Hebrew, 1 minute: the first 60 seconds of the Wikimedia Commons spoken-Wikipedia recording `He-crow.ogg`.
- Hebrew, 5 minutes: that same recording looped to 300 seconds.
- English, 1 minute and 5 minutes: the LibriVox reading of *The Art of War*, chapters 1–2, trimmed to 60 and 300 seconds.

First load is the time from navigation until the page reports that the engine is ready. It includes fetching the WASM runtime from localhost, and it does not include a language pack. Language-pack init is the first load of that pack into the WASM engine. Diarization init is the first fetch of the Nemotron ONNX files plus ONNX Runtime session creation.

## TinyASR

| Mode | Clip | First load | Engine boot | Pack init | Inference | Realtime factor |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Relaxed SIMD | Hebrew 1 min | 1078 ms | 108 ms | 624 ms | 9.96 s | 6.0× |
| Relaxed SIMD | Hebrew 5 min |  |  | cached | 45.6 s | 6.6× |
| Relaxed SIMD | English 1 min |  |  | 484 ms | 6.13 s | 9.8× |
| Relaxed SIMD | English 5 min |  |  | cached | 28.0 s | 10.7× |
| Plain SIMD | Hebrew 1 min | 1072 ms | 112 ms | 624 ms | 20.7 s | 2.9× |
| Plain SIMD | Hebrew 5 min |  |  | cached | 93.2 s | 3.2× |
| Plain SIMD | English 1 min |  |  | 532 ms | 10.9 s | 5.5× |
| Plain SIMD | English 5 min |  |  | cached | 49.8 s | 6.0× |

Relaxed SIMD was about twice as fast as plain SIMD on these clips. The site uses Relaxed SIMD when the browser supports it, and plain SIMD otherwise. Force the fallback with `?wasm=simd`.

## Speaker diarization

NVIDIA Nemotron 3 Diarization, quantized ONNX, WASM, one thread, offline mode. Diarization ran after transcription. The first clip includes model init.

| Clip | Model init | Diarization | Realtime factor | Transcription + diarization wall time |
| --- | ---: | ---: | ---: | ---: |
| Hebrew 1 min | 5.03 s | 14.0 s | 4.3× | 29.8 s |
| Hebrew 5 min | cached | 72.1 s | 4.2× | 118 s |
| English 1 min | cached | 14.3 s | 4.2× | 21.2 s |
| English 5 min | cached | 72.0 s | 4.2× | 101 s |

Diarization stayed faster than realtime on both languages and both lengths. These numbers are from one machine and one browser. A phone will be slower.
