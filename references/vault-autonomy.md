# Vault autonomy (Ink Sepolia 763373)

Source: `yuzu98-protocol` branch `feat/vault-autonomy-and-crt`, `src/`.

**Deployment status:** the live 2026-12-15 contracts come from `main`, where cash-leg moves and NFT claims are owner only. The Slot-3 paths for those two work only after the autonomy branch is deployed. Until then pre-flight reverts and nothing is sent.

## Addresses

| Name | Address |
|---|---|
| YuzuRegistry | `0xbAD25bDA2F3BfDc61a19740B9f8C67f3302becc8` |
| YuzuRelativeStrengthAdapter (RS-MOMENTUM) | `0x6f83fEe908f7cAF20dc0E926E593471cD06616d4` |
| YuzuSocketBay | `0xD82F657Fc54c8807b793b8A9e3A29BD765364132` |
| YuzuCartridge | `0xCA202d58Fe44626d244203cCea8Bb563B4aE8C43` |
| YuzuAccountCompanion | `0x216998355059Fd0448eD5f1F091a308Be0D45766` |
| SepoliaRewardDripper | `0x69279829b53bfF5D46C64d8Eb04b66F25AcA5988` |

## Signatures

```
YuzuAccount.slot4Adapter() returns (address)
YuzuAccount.seatSlot4Adapter(address adapter, bytes params)                 // owner only, 0x = default 20% rotation
YuzuAccount.executeSlot4Strategy(bytes[] pythUpdateData) payable            // owner or AI key
YuzuAccount.claimExternalNftReward(address target, bytes data, address[] guardedNfts)
IYuzuCustomStrategy.evaluate(address vault, bytes params) view returns (bool shouldExecute, address tokenIn, address tokenOut, uint256 amountIn)
YuzuCartridge.supplyToCashLeg(uint256 tokenId, address venue, address asset, uint256 amount) returns (uint256 sharesMinted)
YuzuCartridge.withdrawFromCashLeg(uint256 tokenId, address venue, address asset, uint256 sharesToRedeem) returns (uint256 netToVault, uint256 interestSkim)
YuzuCartridge.lendingPositions(uint256 tokenId, address venue, address asset) view returns (uint256 principalSupplied, uint256 receiptShares)
YuzuRegistry.isCartridgeExecutable(address) returns (bool ok, uint256 authorTokenId, uint256 runPriceYuzu)
YuzuRegistry.venues(address) view returns (bool isListed, bool isPaused, bool isLendingMarket, address receiptToken)
SepoliaRewardDripper.claimRewards()                                         // 0x372500ab, allowlisted on the Sepolia registry
```

## Behaviour that matters

- The default ROM is not listed as a cartridge (`isCartridgeExecutable` returns false). The vault skips that check for its default adapter, so the envelope reports it as executable.
- Stored ROM params have no getter. `hasSignal` and the quoted `amountIn` use default params; the pre-flight uses the stored ones.
- There is no unmount. `seatSlot4Adapter(address(0), ...)` reverts.
- **Shared Slot-2 cap, enforced on chain by `YuzuCartridge`.** Cash-leg receipts (all venues) plus open call collateral may not exceed 20% of (Liquid NAV + open call value) per RAM tier; `writeCoveredCall` and `supplyToCashLeg` revert with `ExposureCapExceeded`. Pricing fails closed: a held receipt worth $0 reverts `UnpricedExposure(asset)`, and a stale or paused receipt or call collateral reverts in the lens. The script's headroom check is a pre-flight only. This applies to the autonomy branch source; the Sepolia cartridge above has no `UnpricedExposure` yet, so do not rely on the cap there until it is redeployed.
- No lending venue registration was found in the Sepolia registry logs, so the cash leg has mock tests only.
- Quotrons (`0x69b5...7Be1`) and WIRED (`0x7c70...FC6c`) have no code on Sepolia.
- The Companion claim guard reverts with `ClaimPricedAssetDecreased` or `GuardedNftMoved`.
