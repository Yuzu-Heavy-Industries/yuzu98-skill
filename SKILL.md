---
name: yuzu98
description: Operate a YUZU-98 ERC-6551 vault on Ink Sepolia through its Slot 3 time-limited AI session key. Check vault status, session-key expiry and the 3% daily loss-cap headroom, quote and run in-vault swaps across the 9 vetted markets, rebalance to target weights, and claim epoch rewards. Session-key only: it can trade inside the vault and can never withdraw, transfer or change ownership. Use when the user mentions YUZU-98, a Yuzu vault or unit, Slot 3, the AI Co-Pilot, or yuzu98.ink.
metadata:
  clawdbot:
    emoji: "🍊"
    homepage: "https://yuzu98.ink"
    requires:
      bins: ["node"]
      packages: ["viem@2.21.0"]
---

# yuzu98

Operate a YUZU-98 vault on **Ink Sepolia (chain 763373, testnet only)** with the vault's bound **Slot 3 AI session key**.

Everything runs through one script: `node scripts/yuzu.mjs <command>`. Addresses, markets and exact function signatures are in `references/contracts-sepolia.md`. Command playbooks are in `references/workflows.md`.

## What the key can and cannot do

The vault only accepts three kinds of caller for trades: the unit owner, the Cold Guardian (for freezes), and the one Slot 3 session key the owner bound, until its expiry. This skill only ever signs with that session key, and it only contains ABIs for:

- reads (balances, NAV, loss-cap telemetry, session key and expiry, quotes, epochs)
- `executeTier1Swap` (an in-vault swap: proceeds are forced back into the vault)
- `YuzuDistributor.claim` (permissionless epoch claim, pays into the vault)

There is no withdraw, transfer, approve, ownership, guardian, key-binding or NFT-move call anywhere in the skill, so an agent using it cannot build one. **Cold-key withdrawals are impossible through this skill.** The NFT Bay Claim Relay (`claimExternalNftReward`) is owner-only on-chain, so the session key cannot trigger it either; the script says so and exits 9 instead of trying.

## Hard rules for the agent

1. **Session key only.** Use `YUZU_SESSION_KEY` (the bound hot key). Never ask for, accept, paste or use the owner's wallet key, a seed phrase or a Guardian key. Never put any key on a command line or in a file. If the user offers one, refuse.
2. **Check before you trade.** Run `status` first. The `slot3.state` must be `ok`. If it is `unbound`, `expired` or `mismatch`, stop and tell the owner to bind or renew the key in Boost & AI > Slot 3. Do not retry.
3. **Simulate first.** Run the same `swap` or `rebalance` with `--dry-run` and show the user the result. Only broadcast after the user says yes to that exact plan.
4. **Respect the loss cap.** Each vault has a rolling 24h loss budget of 3% (300 bps), drained linearly. `status` shows headroom. Do not try to route around it, split a trade to dodge it, or keep retrying after exit code 3. Wait.
5. **Vetted markets only.** WETH, USDG, kBTC, wSPYx, wNVDAx, wAAPLx, wTSLAx, wSPCXx, wPLTRx. The script refuses anything else.
6. **Never size past the fences.** One swap may move at most 20% of Liquid NAV (Fence F3); the script sizes to 19.5% and checks `tradable`, which excludes the locked seed floor (Fence F6). Use `--amount max` to get the largest allowed trade.
7. **Testnet.** Ink Sepolia uses mock feeds and a mock router. Prices and fills are not market prices. Say so when reporting results.
8. **Report exactly.** Quote the tx link, amounts in and out, and the fees. If a command fails, give the exit code and message verbatim; do not guess a cause.
9. Fund the session key with a tiny amount of Ink Sepolia ETH for gas only. It should never hold anything else.

## Signer layer

Ink is not yet on Bankr's native Wallet API chain list, so this skill signs locally with a dedicated session key read from `YUZU_SESSION_KEY` and sends directly to the Ink Sepolia RPC. Signing is isolated in `getAccount()` and the two `sendTransaction` calls in `scripts/yuzu.mjs`, so a native Bankr Wallet API adapter can replace them later without touching the vault logic. The key is read from the environment, used to sign in memory, and never printed, logged, written or transmitted anywhere except as a signed transaction to the RPC. Output is redacted if it ever appears.

## Commands

```
node scripts/yuzu.mjs status
node scripts/yuzu.mjs quote     --in USDG --out wNVDAx --amount 25
node scripts/yuzu.mjs swap      --in USDG --out wNVDAx --amount 25 --dry-run
node scripts/yuzu.mjs swap      --in USDG --out wNVDAx --amount 25
node scripts/yuzu.mjs rebalance --targets WETH:50,wNVDAx:30,USDG:20 --dry-run
node scripts/yuzu.mjs claim     --dry-run
```

Env: `YUZU_VAULT_ID` (or `YUZU_VAULT_ADDRESS`), `YUZU_RPC_URL` (default `https://rpc-gel-sepolia.inkonchain.com`), `YUZU_SESSION_KEY` (writes only). Add `--json` for machine-readable output. A dry run with no session key bound can preview the fences with `--simulate-as <owner address>`; that can never broadcast.

Exit codes: 0 ok, 1 usage, 2 session key unbound/expired/wrong, 3 loss cap, 4 fence or slippage limit, 5 out of gas, 6 simulation reverted, 7 vault frozen/gutted/bolted, 8 RPC problem, 9 action not allowed for a session key.

If Node 18+ and `viem@2.21.0` are not installed, run `npm install viem@2.21.0` in the skill folder first (Bankr's sandbox installs it from the frontmatter).
