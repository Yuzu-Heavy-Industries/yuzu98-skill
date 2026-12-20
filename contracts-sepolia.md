# YUZU-98 on Ink Sepolia: addresses and session-key surface

Source: the Ink Sepolia deployment manifest (`deployments/ink-sepolia.json`, redeployed 2026-12-15) and the contract source in `src/`. Testnet only. Mock oracles and a mock router are used for prices and fills.

## Network

| | |
|---|---|
| Chain | Ink Sepolia |
| Chain ID | 763373 (`0xba5ed`) |
| RPC | https://rpc-gel-sepolia.inkonchain.com (fallback https://rpc-qnd-sepolia.inkonchain.com) |
| Explorer (Blockscout) | https://explorer-sepolia.inkonchain.com |
| Gas token | ETH (test) |

The CLI reads `eth_simulateV1` on the Gelato RPC for exact multi-step simulation, and falls back to `eth_estimateGas` if the RPC lacks it.

## Contracts the skill touches

| Name | Address |
|---|---|
| Yuzu98v2 (mainframe, ERC-721 units) | `0x0A8757d7F0A0861dae7b0e181edeea64D975154D` |
| YuzuAccountCompanion | `0x216998355059Fd0448eD5f1F091a308Be0D45766` |
| YuzuNavLens | `0x9F96A0D88D6E58683328023Bcc2B6f5F2151C9b8` |
| YuzuRegistry | `0xbAD25bDA2F3BfDc61a19740B9f8C67f3302becc8` |
| YuzuDistributor | `0x676cc96DEC4969f462DCE3B2E16a20808818FBb8` |
| SepoliaRewardNFT (mock) | `0xC7c74e848BDf9b5CaCdE4474f2FdB3ccd2C8219f` |
| SepoliaRewardDripper (mock) | `0x69279829b53bfF5D46C64d8Eb04b66F25AcA5988` |

Each unit's vault is its own ERC-6551 `YuzuAccount`. Resolve it with `Yuzu98v2.getVaultAddress(unitId)`; never assume it.

## Vetted markets (all priced in the registry)

| Symbol | Address | Class |
|---|---|---|
| WETH | `0x4200000000000000000000000000000000000006` | crypto |
| USDG | `0xB55d2009BA84f8f379394e0729016858B0D9f22F` | crypto |
| kBTC | `0xC72538f86d8Ae7239CCe2d1336c207d0a858288C` | crypto |
| wSPYx | `0x073012EbDE2C9F688A09114d8461953aed1C73c1` | xStock |
| wNVDAx | `0x0bbf6410567bbfff580001c75cA8EE8697689907` | xStock |
| wAAPLx | `0x7940e455d219e7E6C4C099ef5fdeCd4AA204f05e` | xStock |
| wTSLAx | `0x7a4ED769141DA77250a6771a997932aD4D40ee77` | xStock |
| wSPCXx | `0x413a4d8d8755603ea0767762ed08F6F0C2Aa9A68` | xStock |
| wPLTRx | `0xD2aF3e4fC0fEBA4495248E341a2015f901c90DE1` | xStock |

Mock USDC (`0x509Fe54Ee35034DE80b4c78758573615d1ae1119`) is **not** priced and is not tradable. The desk fee is taken from the crypto leg of a trade only; an xStock-to-xStock swap pays none.

## Slot 3 session-key rules (from `YuzuAccount.sol`)

- The vault owner binds one key with `setAiSessionKey(address key, uint256 expiry)` (owner-only, vault must be live). `expiry` is a unix timestamp in seconds.
- The key is valid while `msg.sender == aiSessionKey && aiSessionKey != address(0) && block.timestamp <= aiSessionExpiry`.
- The owner or the Cold Guardian can revoke it at any time. A Guardian panic freeze and an NFT transfer of the unit both clear it.
- Only two entry points accept the key: `executeTier1Swap` and `executeSlot4Strategy`. This skill uses only the first.
- `claimExternalNftReward` was made **owner-only** in the final freeze patch (2026-11-27). The session key is rejected with `OnlyOwner`. From the source, and an `eth_call` from a non-owner address on this deployment also reverts with `OnlyOwner`. A live bound session key has not been tested against it yet.
- Binding, revoking, withdrawing, Tier-3 actions, guardian actions and NFT moves are owner or guardian only and are not in this skill.

## Fences that apply to every session-key swap

| Fence | Rule |
|---|---|
| F2 | Only registry routes between priced assets (`hasActiveRoute`) |
| F3 | One swap's input value is at most 20% of Liquid NAV |
| F4 | Both assets must have fresh price feeds |
| F5 | Each trade must leave Liquid NAV at 99% or more; a rolling 24h loss budget of 300 bps (3%) drains linearly and reverts when exceeded |
| F6 | Seed reserve (`seedUnits`) can never be traded below; the router gets a transfer, never an approval |
| F8 | Output at least 99% of the oracle-fair quote; proceeds are paid to the vault only |
| Desk fee | 25 bps at RAM tier 1 down to 5 bps at tier 5 (`deskFeeBpsFor`), on the crypto leg |

## Exact functions the CLI calls

Writes (signed by the session key):

```
YuzuAccount (vault).executeTier1Swap(address tokenIn, address tokenOut, uint256 amountIn, bytes[] pythUpdateData) payable
YuzuDistributor.claim(uint256 epoch, uint256 tokenId, bytes[] pythUpdateData) payable      // permissionless
```

Reads:

```
Yuzu98v2:            ownerOf(uint256) getVaultAddress(uint256) grade(uint256) isGutted(uint256) boltState(uint256) commissionedCount()
YuzuAccount:         tokenId() aiSessionKey() aiSessionExpiry() guardianFrozen() lossBudgetBps() seedUnits(address) rewardPayoutAsset()
YuzuAccountCompanion: deskFeeBpsFor(address) accountTelemetry(address)
YuzuNavLens:         quote(address,address,uint256) valueOf(address,uint256) getLiquidNavUsd(address) tryGetNav(address)
YuzuRegistry:        hasActiveRoute(address,address) isPricedAsset(address)
YuzuDistributor:     currentEpoch() unitWeight(uint256,uint256) epochClaimed(uint256,uint256) epochPools(uint256)
ERC-20:              balanceOf(address) decimals()
SepoliaRewardNFT:    balanceOf(address)
SepoliaRewardDripper: lastClaim(address) perNft() COOLDOWN()
```

Enums: grade 0 SEALED, 1 PRODUCTION, 2 COMMERCIAL, 3 LABORATORY, 4 PROTOTYPE, 5 HQ_FOUNDER. Seed mode 0 US_BASKET, 1 NON_US_XSTOCK. Bolt 0 UNBOLTED, 1 BOLTED, 2 UNBOLTING (trades need UNBOLTED).

## Autocompound

When the vault's owner has set a reward payout asset (`rewardPayoutAsset`), `YuzuDistributor.claim` pays the epoch's WETH into the vault and the vault swaps it into that asset inside the same transaction (0% desk fee, 50 bps max slippage, only if the payout is at least 0.001 WETH). A session key cannot change that setting; `status` and `claim` only report it.
