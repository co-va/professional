# OCR runtime for private local order-photo review

Tesseract.js-core distributed LSTM non-SIMD WebAssembly bundle: upstream
https://github.com/naptha/tesseract.js-core/blob/master/tesseract-core-lstm.wasm.js
(upstream Git blob 57d52b25a1438b086ba0ae8c49e9105957f306b3).
Only an ESM default export was appended to the distributed bundle.
The English/Russian fast models are the unchanged gzip files from
https://github.com/naptha/tessdata/tree/gh-pages/4.0.0_fast
(upstream blobs 1760dd17b82cb60eb574332001de306e2a0b4368 and
d3b19e9c0a6e4c948e45a11da1e4c4851effbf72), encoded as JSON base64 for the existing static runtime.
See the included Apache-2.0 licenses. No user photos, OCR results or private data are bundled.
The worker uses only these same-origin assets and never sends photo data to an endpoint.
