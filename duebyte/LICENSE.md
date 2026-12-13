# DueByte component licenses

Copyright © 2026 Vadym Zakrevskiy (Вадим Анатолійович Закревський).

I, Vadym Zakrevskiy, in my personal capacity, grant each recipient a non-exclusive license to the DueByte software in which I hold the applicable rights, under the component terms below. This grant takes effect on publication. Leges Universum LLC is the listing applicant. The licensor for this grant is Vadym Zakrevskiy.

| Component | SPDX license identifier | Terms |
| --- | --- | --- |
| DueByte Server, node and network rules, including shared validation, consensus, issuance and settlement code | AGPL-3.0-only | [GNU Affero General Public License, version 3](LICENSES/AGPL-3.0-only.txt) |
| DueByte Home wallet, desktop interface and Home-specific code | GPL-3.0-only | [GNU General Public License, version 3](LICENSES/GPL-3.0-only.txt) |
| Independent DueByte integration utilities and examples identified below | Apache-2.0 | [Apache License, version 2.0](LICENSES/Apache-2.0.txt) |

### Personal declarations by component

Published 13 December 2026 by Vadym Zakrevskiy in his personal capacity. The declarations identify the applicable grants and their source boundaries for the named releases and review code.

- [DueByte Server and shared network rules](declarations/server.md)
- [DueByte Home and wallet interface](declarations/home.md)
- [Standalone integration and verification tools](declarations/tools.md)

### DueByte 0.3.194

See the [Home and Server third-party license register](THIRD-PARTY-NOTICES-0.3.194.md) for upstream component licenses, original notices and release-specific cryptographic and multimedia build evidence.

I apply the same component licenses to my original contributions in the [0.3.194 Home and Server release](https://github.com/leges-universum/sunphi/releases/tag/duebyte-v0.3.194). The file-level rules below apply to this release. The [release source](https://github.com/leges-universum/sunphi/tree/935d2ef33873af8fd92d9d716b904da57b0ccd79) and its [additional source reference](https://github.com/leges-universum/sunphi/blob/935d2ef33873af8fd92d9d716b904da57b0ccd79/SOURCE.txt) identify the versions used for this release. The standalone tools declaration identifies the four independently published tools by file.

## Source and release coverage

The grant covers the first-party software in the [published review tree](released-source/), the corresponding code in the named Home and Server distributions documented there, and the first-party application code in [DueByte 0.3.193](https://github.com/leges-universum/sunphi/tree/de53823388918b6eb84c4e3a8f83f218fb13b435) and its matching Home and Server distributions. A later release may incorporate this notice by reference. Use the following rules in order to identify the license of a file.

1. Retain each third-party component's own license, notices and attribution. This includes dependencies, vendored code, runtimes, fonts and third-party contributions. Where a file contains material from another rights holder, this grant covers only my own contribution. The grant covers software, and grants no trademark rights in the DueByte name or logos.
2. The standalone integration and verification tools [verify-release.mjs](verify-release.mjs), [verify-canonical.mjs](verify-canonical.mjs), [verify-economics.mjs](verify-economics.mjs) and [Test-WindowsPublishers.ps1](Test-WindowsPublishers.ps1) use Apache-2.0. For additional standalone client libraries or examples, look for an explicit Apache-2.0 notice. Software loaded or inspected by a tool retains its component license.
3. First-party wallet interface and desktop code under `sunphi-network-next/sunphi-wallet/` and `sunphi-network-next/desktop/` uses GPL-3.0-only across all copies. The same applies to the Home user interface, including `checkpoint-trial/consumer.html` and `checkpoint-trial/wallet.html`, and the project's Tryton application modules under `integrations/tryton/`. Third-party Tryton software retains its own terms.
4. The remaining first-party Server and node implementation, network rules, consensus bridge and their build scripts use AGPL-3.0-only. A copy of node or protocol code bundled with Home, including compatibility readers, keeps AGPL-3.0-only. Use the matching Server distribution to identify shared files by their relative application path after removing target, archive and compatibility prefixes. Home-only application source and build scripts use GPL-3.0-only. Combining GPLv3 and AGPLv3 components is addressed in section 13 of the two licenses.

The component notice applies to code distributed with this notice and the releases identified above. Other projects hosted in this repository and operator or customer data are outside its scope. Keep this notice and the applicable license texts when redistributing covered software, along with notices and source required by the applicable license.

## Source for users

Operators distributing binaries should identify the exact version they supply and provide the corresponding source as the applicable license requires. Operators running a modified AGPL node that supports remote interaction must prominently offer its remote users access to the corresponding source for the version they operate, as specified in section 13. An unmodified upstream source link is sufficient only if it provides the corresponding source for that version.
