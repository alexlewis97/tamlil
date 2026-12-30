# Benchmark

Measured in headless Chrome 157 on this Linux VM (4 cores), serving the production build from localhost. The clip is a 10 min 14 s Hebrew radio interview from Kan, `ב' הנבחרים`, stored for the test as a 128 kb/s MP3. It includes the station open and more than one speaker. Language was set to Hebrew. Speaker separation was on.

Realtime factor is audio duration divided by stage time. Wall time is from choosing the file until the page reports that the job finished.

Chrome's CPU throttle does not slow Web Workers in this browser: a worker loop took 378 ms at 1× and 378 ms at 4×, and the old pipeline stayed at 253 s with the throttle set to 4×. The mobile-style measurement therefore pins Chrome to one CPU with `taskset`. Under that pin, `navigator.hardwareConcurrency` is 1.

## Where the time went

Before the change, the stages ran one after another. Silero VAD and TinyPar punctuation run inside the TinyASR file handle, so their time is included in transcription. Rendering the finished transcript took a few tens of milliseconds.

| Stage | Desktop before | One core before |
| --- | ---: | ---: |
| Decode MP3 | 1.48 s | |
| Resample to 16 kHz mono | 0.08 s | |
| Decode stage on the page, including the file read | 2.0 s | 2.0 s |
| Language-pack init | 0.66 s | 1.21 s |
| Transcription, including VAD and punctuation | 92.1 s | 96.5 s |
| Diarization model init | 5.1 s | 6.5 s |
| Diarization | 149.5 s | 153.2 s |
| Wall time | 249.7 s | 259.4 s |

Diarization was the long pole. It started only after transcription finished, and it ran on one ONNX Runtime thread. Transcription itself used one ASR worker.

## After

On a machine with at least 3 cores, transcription is split across `hardwareConcurrency - 1` workers, capped at 4, and diarization runs at the same time. Diarization uses up to 3 ONNX Runtime threads when the page is cross-origin isolated. On 1 or 2 cores the two jobs stay sequential, because overlapping them on one core slowed transcription from 96 s to 198 s and did not reduce wall time.

| Stage | Desktop after | One core after |
| --- | ---: | ---: |
| Decode | 1.48 s | 1.70 s |
| Resample | 0.11 s | 0.17 s |
| Language-pack init | 0.79 s | 1.28 s |
| Transcription | 38.4 s, 3 workers | 95.3 s, 1 worker |
| Diarization init | 7.3 s | 6.6 s |
| Diarization | 90.6 s | 154.5 s |
| Render | 0.04 s | 0.09 s |
| Wall time | 100.1 s | 260.0 s |
| First transcript words | 4.5 s | 4.6 s |

Desktop wall time fell from 249.7 s to 100.1 s, about 2.5×. Transcription itself went from 92.1 s to 38.4 s. Diarization went from 149.5 s to 90.6 s and became the remaining limit, which is why the wall time is about 100 s rather than the transcription time. The one-core wall time stayed about 260 s. The transcript still appears while recognition is running, and the progress bar shows the remaining time.

These numbers are from one machine. A phone with fewer or slower cores will be closer to the one-core column.

## Live recording

Measured on the production preview, phone viewport 390×844, fake microphone, speaker separation on.

Streaming is the Nemotron Arrival-Order Speaker Cache plus FIFO encoder state. Live mode is q4 `low_latency`: 9 encoder frames plus 4 look-ahead frames, 1,040 ms of input latency. It is not a set of independent windows linked later by embeddings.

| Clip | Cores | First speaker | Second speaker | Live speakers | Final speakers | Live infer | Stop to done | CPU avg / peak |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 24 s, 2 English speakers | 4 | 6.4 s | 10.5 s | 2 | 2 | 21.4 s | 8.5 s | 259% / 321% |
| 150 s interview | 4 | 6.9 s | 18.9 s | 2 | 2 | 147.1 s | 20.3 s | 343% / 418% |
| 309 s, 3 Hebrew speakers | 4 | 6.9 s | 26.1 s | 2 | 3 | 306.9 s | 36.8 s | 353% / 446% |
| 24 s, 2 English speakers | 1 | 14.5 s | — | 1 | 2 | 22.4 s | 12.7 s | 91% / 96% |
| 309 s, 3 Hebrew speakers | 1 | 13.0 s | 117.5 s | 2 | 3 | 314.0 s | 142.0 s | 97% / 125% |

On the 3-speaker clip, the offline pass first marks the third speaker at 3:59. The live pass stayed at two speakers through the end of the recording, on both q4 and int8. Stopping no longer waits for unfinished live chunks: those chunks are dropped and the offline pass replaces the labels. On one core, the live transcript of the 309 s clip stopped growing at 4:15 and caught up after stop.
