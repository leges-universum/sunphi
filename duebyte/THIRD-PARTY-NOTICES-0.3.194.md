# DueByte 0.3.194 third-party license register

This register covers the [published x64 archives](https://github.com/leges-universum/sunphi/releases/tag/duebyte-v0.3.194) for Home on Windows, Home on Linux and Server on Linux, including their compatibility readers. The [personal declarations](LICENSE.md) apply to the original DueByte contributions identified there. The following third-party software retains its upstream copyrights and terms.

| Distributed component | Editions | Terms and where to find them |
| --- | --- | --- |
| Node.js and bundled libraries | All three | Node.js is MIT. Read the composite `runtime/Node-LICENSE.txt` for component-specific terms, including OpenSSL, V8 and libuv. The Windows application payload is under `resources/app/`. [Node.js 24.22.3 notices](https://github.com/nodejs/node/blob/v24.22.3/LICENSE) and [24.13.0 compatibility runtime notices](https://github.com/nodejs/node/blob/v24.13.0/LICENSE). |
| JavaScript package dependencies | All three | MIT, ISC and BlueOak-1.0.0. See the [package-by-package register](notices/0.3.194/components.md#javascript-packages), the release lockfiles and the licenses in `node_modules/`. |
| CometBFT, embedded consensus and Go dependencies | All three | CometBFT v0.38.26 is Apache-2.0. The current embedded ABCI application records a local replacement of that module. See the [Go register](notices/0.3.194/components.md#go-modules) for upstream source, copyrights, NOTICE files and distinct licenses, including MPL-2.0 for HashiCorp HCL and golang-lru. The Go runtime is covered by the [Go license](https://go.dev/LICENSE). |
| Electron 44.8.0 and Chromium 152.0.7977.167 | Home for Windows | Electron is MIT (`LICENSE`). The archive's `LICENSES.chromium.html` contains the upstream credits for 780 component entries, including BoringSSL, SwiftShader, Vulkan and DirectX Shader Compiler. The three Microsoft binaries `d3dcompiler_47.dll`, `dxcompiler.dll` and `dxil.dll` are distributed in the Windows desktop runtime. The SDK redistribution terms for the individual Microsoft binaries require separate review before repackaging. [Upstream runtime and credits](https://github.com/electron/electron/releases/tag/v44.8.0). |
| FFmpeg shared library | Home for Windows | LGPL-2.1-or-later for the verified build. The FFmpeg entry in `LICENSES.chromium.html` describes additional file-level terms. See build evidence below. |
| Inter font | All three | SIL Open Font License 1.1, The Inter Project Authors. See `sunphi-network-next/desktop/brand/Inter-LICENSE.txt`. |
| IBM Plex Mono and jsPDF in the bank demo | Both Home editions | IBM Plex Mono is SIL OFL-1.1, IBM Corp., reserved font name “Plex”. jsPDF is MIT, James Hall and yWorks GmbH. The demo includes `IBM-Plex-Mono-OFL.txt` and `jsPDF-LICENSE.txt`. |

## Cryptographic implementations

**ML-DSA-44** is a digital signature parameter set specified in [NIST FIPS 204](https://doi.org/10.6028/NIST.FIPS.204). The wallet badge identifies the signature scheme. Product certification is a separate matter.

| Code path | Implementation and evidence | Terms |
| --- | --- | --- |
| Wallet signing, verification and verification of validator signatures | The packaged `checkpoint-trial/pq-owner-address.mjs`, `crypto.mjs` and `wallet-block-votes.mjs` call Node's crypto API. The primary Node runtime uses OpenSSL 3.5.9. The compatibility runtime includes OpenSSL 3.5.4. On the released Windows Node runtime, an ephemeral ML-DSA-44 key produced a 2,420-byte signature. Verification succeeded for the original message and failed for a changed message. | Node.js MIT and [OpenSSL 3.5.9 Apache-2.0](https://github.com/openssl/openssl/blob/openssl-3.5.9/LICENSE.txt), with the bundled notices. |
| Embedded validator and network implementation | The current `duebyte-abci` executables on Windows and Linux contain the Cloudflare CIRCL v1.6.3 ML-DSA-44 package. ML-DSA-65 symbols are also present. The standalone CometBFT binaries and historical readers have distinct dependency records. Symbol presence identifies compiled code and does not establish which scheme a particular network vote used. | [CIRCL v1.6.3](https://github.com/cloudflare/circl/blob/v1.6.3/LICENSE), BSD-3-Clause, copyright Cloudflare. See the Go register for additional file-level notices. |
| Other cryptographic dependencies of the Go executables | `golang.org/x/crypto`, Oasis `curve25519-voi`, Decred `secp256k1/v4` and `highwayhash` are recorded in Go build information. | BSD-3-Clause, BSD-3-Clause, ISC and Apache-2.0 respectively. Versions and source notices are in the Go register. |
| Desktop browser engine | BoringSSL appears in Chromium's credits in the Windows desktop package. | The BoringSSL entries in `LICENSES.chromium.html` supply its composite notices. |

## FFmpeg build evidence

The Windows release contains `ffmpeg.dll` with SHA-256 `c5d6728608e90550f4de8c97399689f5ae6b6875b8073f74ed2985a68479ae1c`. Its bytes match the DLL in Electron's official [Windows x64 runtime archive](https://github.com/electron/electron/releases/download/v44.8.0/electron-v44.8.0-win32-x64.zip), whose SHA-256 is `1c9319bab793492715f7668e0be0e6a30bf2a8577275e40035bd33601bf6f573`.

Electron's [build arguments](https://github.com/electron/electron/blob/v44.8.0/build/args/all.gn) select Chrome branding and enable proprietary codecs. Its [dependency manifest](https://github.com/electron/electron/blob/v44.8.0/DEPS) pins Chromium 152.0.7977.167. [Chromium's manifest](https://chromium.googlesource.com/chromium/src/+/refs/tags/152.0.7977.167/DEPS) pins FFmpeg revision `2b68d2babae73714846961fb0ee47e3b3d2e39a9`. The [Windows x64 configuration](https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/2b68d2babae73714846961fb0ee47e3b3d2e39a9/chromium/config/Chrome/win/x64/config.h) identifies LGPL version 2.1 or later and sets CONFIG_GPL, CONFIG_NONFREE and CONFIG_VERSION3 to zero. The exact upstream [FFmpeg source tree](https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/2b68d2babae73714846961fb0ee47e3b3d2e39a9/) and [Electron patch series](https://github.com/electron/electron/tree/v44.8.0/patches) identify the build inputs. Codec patent permissions depend on the codec, use and jurisdiction and are outside this copyright register.

## Verification scope

The three release archive hashes matched the public release asset digests. The [inventory](notices/0.3.194/components.md) lists archive and Go binary fingerprints, module versions and platform coverage. It includes the versioned Go source notices alongside the register. This is a release documentation supplement. The signed installation archives retain their original bytes and embedded notices.
