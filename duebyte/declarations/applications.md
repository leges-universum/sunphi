# DueByte applications | Declaration of copyright ownership and reservation of rights

**21 December 2026**  
**Copyright © 2026 Vadym Zakrevskiy (Вадим Анатолійович Закревський), in his personal capacity.**

Vadym Zakrevskiy claims exclusive ownership of the copyright in his original contributions to two applications built on the DueByte network. This declaration covers his original source code, interface designs, text and documentation to the extent protected by law, including those contributions distributed within DueByte Home and DueByte Server.

## Applications covered

1. **P2P payments with card payout.** The application separates the sender’s transfer instruction from the recipient’s choice of a payout method. Its implementation includes transfer details, payout eligibility, quotes and reconciliation of provider responses.
2. **B2B payments with escrow.** The application records the parties’ choice of a reviewer, fee approvals, agreed conditions, signed decisions, objections and supporting records for release or refund.

These descriptions identify the works. They do not represent an offer of card payout, custody or escrow services. A signed decision alone does not transfer funds.

## Source references

The following examples identify the application code in the published [Home 0.3.240 and Server 0.3.234 release](https://github.com/leges-universum/sunphi/releases/tag/duebyte-v0.3.240). They do not change the terms of any file.

| Application | Home | Server |
| --- | --- | --- |
| P2P | [International payments interface](https://github.com/leges-universum/sunphi/blob/f7ced2bab280ea96e16eaf501ff0eba4c6782567/sunphi-network-next/checkpoint-trial/wallet.html) and [route logic](https://github.com/leges-universum/sunphi/blob/f7ced2bab280ea96e16eaf501ff0eba4c6782567/sunphi-network-next/checkpoint-trial/international/routes.mjs) | [International payment routes](https://github.com/leges-universum/sunphi/blob/f7ced2bab280ea96e16eaf501ff0eba4c6782567/release-source/server-linux-x64/sunphi-network-next/checkpoint-trial/international/routes.mjs) |
| B2B | [Escrow appointments](https://github.com/leges-universum/sunphi/blob/f7ced2bab280ea96e16eaf501ff0eba4c6782567/sunphi-network-next/checkpoint-trial/escrow-desk.mjs) and [review mandate](https://github.com/leges-universum/sunphi/blob/f7ced2bab280ea96e16eaf501ff0eba4c6782567/sunphi-network-next/checkpoint-trial/mandate.mjs) | [Agreement rules](https://github.com/leges-universum/sunphi/blob/f7ced2bab280ea96e16eaf501ff0eba4c6782567/release-source/server-linux-x64/sunphi-network-next/checkpoint-trial/international/agreement227.mjs) |

## Existing licences and boundaries

Copyright ownership and permission to use software are separate. Publication of the source does not transfer ownership. All rights not otherwise granted or permitted by law are reserved.

The [component notice](../LICENSE.md), the [Home](home.md), [Server](server.md) and [tools](tools.md) declarations and applicable file and distribution licences remain in effect within their stated scopes. This declaration does not revoke or restrict existing grants, including rights to use, study, modify, redistribute or commercially use covered software under the applicable GPL, AGPL or Apache terms. It imposes no additional licence condition.

Each third party retains its own rights. This declaration makes no claim to general payment or escrow methods, independent implementations, public network standards, third-party assets, customer records or the works of other contributors. No trademark rights or authority to represent DueByte are granted by this notice.

[Currency signs](../symbols/) · [DueByte](https://duebyte.com/#applications) · [Rights enquiries](mailto:partnerships@duebyte.com)
