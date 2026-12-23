import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeErrorResult, toFunctionSelector, decodeFunctionData } from "viem";
import * as core from "./autonomy-core.mjs";
import { gasFees, claimData } from "./autonomy.mjs";

const A = (n) => "0x" + String(n).repeat(40);
const [OWNER, AI, VAULT, GUARD, VENUE, ASSET, RECEIPT, NFT] = [1, 2, 3, 4, 5, 6, 7, 8].map(A);
const revert = (errorName) => ({ ok: false, revertData: encodeErrorResult({ abi: core.ERRORS, errorName }) });

function mock(over = {}) {
  const s = { gutted: false, paused: false, rom: core.ADDR.rom, signal: true, sim: { ok: true }, sims: [], ...over };
  const values = {
    getVaultAddress: VAULT, ownerOf: OWNER, isGutted: s.gutted, boltState: 0,
    aiSessionKey: AI, aiSessionExpiry: 2000n, guardianFrozen: false, coldGuardian: GUARD, slot4Adapter: s.rom,
    isCartridgeExecutable: [false, 0n, 0n], evaluate: [s.signal, ASSET, RECEIPT, 5n],
    venues: [true, s.paused, true, RECEIPT], ramTier: 1, getLiquidNavUsd: s.nav ?? 1000n, getPricedAssets: [ASSET],
    lendingPositions: [10n, 10n], seedUnits: 1n, getNftCollections: [NFT], isAllowedClaimRelay: true,
    lastClaim: 0n, COOLDOWN: 0n, perNft: 3n
  };
  s.io = {
    now: async () => 1000n,
    read: async (address, abi, fn, args) => (fn === "valueOf" ? args[1] : fn === "balanceOf" ? 100n : values[fn]),
    simulate: async (from, to, data) => { s.sims.push({ from, to, data }); return s.sim; }
  };
  return s;
}
const sender = () => { const sent = []; return { sent, send: async (tx) => { sent.push(tx); return { txHash: "0xabc" }; } }; };
const cash = { tokenId: 0, venue: VENUE, asset: ASSET, op: "SUPPLY", amount: 5n };
const claim = { tokenId: 0, target: core.ADDR.dripper, data: "0x372500ab" };

test("(a) every execute refuses without YUZU_SLOT3_KEY", async () => {
  const { sent, send } = sender();
  for (const [fn, p] of [[core.execute_slot4_strategy, { tokenId: 0 }], [core.execute_cash_leg, cash], [core.execute_nft_reward_claim, claim]])
    assert.equal((await fn(mock().io, p, undefined, send)).code, "READ_ONLY");
  assert.equal(sent.length, 0);
});

test("owner and unbound keys are refused", async () => {
  const { sent, send } = sender();
  assert.equal((await core.execute_slot4_strategy(mock().io, { tokenId: 0 }, OWNER, send)).code, "ERR_FORBIDDEN_KEY");
  assert.equal((await core.execute_slot4_strategy(mock().io, { tokenId: 0 }, A(9), send)).code, "ERR_NOT_AUTHORIZED");
  assert.equal(sent.length, 0);
});

test("(b) NO_SIGNAL sends nothing", async () => {
  const { sent, send } = sender();
  assert.equal((await core.execute_slot4_strategy(mock({ signal: false }).io, { tokenId: 0 }, AI, send)).code, "NO_SIGNAL");
  assert.equal(sent.length, 0);
});

test("(b) unmounted and cooldown", async () => {
  assert.equal((await core.simulate_slot4_strategy(mock({ rom: core.ZERO }).io, { tokenId: 0 })).code, "ERR_ROM_UNMOUNTED");
  const cold = mock({ sim: revert("Slot4CooldownActive"), signal: false });
  assert.equal((await core.simulate_slot4_strategy(cold.io, { tokenId: 0 })).code, "ERR_ROM_COOLDOWN");
  const env = await core.get_actionable_envelope(cold.io, { tokenId: 0 });
  assert.equal(env.slot4.cooldownActive, true);
  assert.equal(env.slot4.canAiExecute, false);
  assert.equal(env.slot4.romExecutable, true); // default ROM, unlisted in the registry
});

test("(c) paused or gutted escalates to the owner and never simulates a retry", async () => {
  for (const over of [{ paused: true }, { gutted: true }]) {
    for (const op of ["SUPPLY", "WITHDRAW"]) {
      const s = mock(over), { sent, send } = sender();
      const r = await core.execute_cash_leg(s.io, { ...cash, op }, AI, send);
      assert.equal(r.code, "OWNER_CASH_LEG_EXIT");
      assert.equal(r.escalation.signer, "owner");
      assert.equal(sent.length + s.sims.length, 0);
    }
  }
});

test("cash leg enforces seed floor and RAM cap", async () => {
  assert.equal((await core.simulate_cash_leg(mock().io, { ...cash, amount: 100n })).fence, "F6");
  assert.equal((await core.simulate_cash_leg(mock({ nav: 100n }).io, { ...cash, amount: 99n })).error, "RamSlot2CapExceeded"); // 20% of 100 = 20, 10 used
  assert.equal((await core.simulate_cash_leg(mock().io, { ...cash, amount: 99n, op: "WITHDRAW" })).ok, true);
});

test("(d) WIRED redeem() and other asset-moving selectors are blocked", async () => {
  const s = mock();
  for (const sig of ["redeem()", "redeem(uint256)", "burn(uint256)", "setSkipNFT(bool)", "approve(address,uint256)", "transferFrom(address,address,uint256)"]) {
    const r = await core.simulate_nft_reward_claim(s.io, { tokenId: 0, target: core.ADDR.wired, data: toFunctionSelector(sig) });
    assert.equal(r.code, "BLOCKED_SELECTOR", sig);
  }
  assert.equal(s.sims.length, 0);
});

test("(d) guardedNfts is populated from the vault's collections", async () => {
  const s = mock();
  const r = await core.simulate_nft_reward_claim(s.io, claim);
  assert.deepEqual(r.guardedNfts, [NFT]);
  const { args } = decodeFunctionData({ abi: core.ABI.vault, data: s.sims[0].data });
  assert.equal(args[2][0].toLowerCase(), NFT);
});

test("(e) happy path for all three Tier-2 actions", async () => {
  for (const [sim, exec, p] of [[core.simulate_slot4_strategy, core.execute_slot4_strategy, { tokenId: 0 }],
    [core.simulate_cash_leg, core.execute_cash_leg, cash], [core.simulate_nft_reward_claim, core.execute_nft_reward_claim, claim]]) {
    assert.equal((await sim(mock().io, p)).code, "SIMULATED");
    const { sent, send } = sender();
    assert.equal((await exec(mock().io, p, AI, send)).code, "SENT");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].value, 0n);
  }
});

test("owner-only deployment: simulation revert stops the send", async () => {
  const { sent, send } = sender();
  assert.equal((await core.execute_nft_reward_claim(mock({ sim: revert("OnlyOwner") }).io, claim, AI, send)).code, "ERR_NOT_AUTHORIZED");
  assert.equal(sent.length, 0);
});

test("selectors, unmount refusal and gas caps", () => {
  for (const r of core.RELAYS) assert.equal(toFunctionSelector(r.signature), r.selector, r.name);
  assert.equal(toFunctionSelector("hardwire(uint256)"), "0xb63c28b2");
  assert.equal(toFunctionSelector("activate(uint256)"), "0xb260c42a");
  assert.equal(claimData({ relay: "SepoliaRewardDripper" }), "0x372500ab");
  assert.equal(core.proposeSetRom(VAULT, core.ZERO).code, "ERR_UNMOUNT_UNSUPPORTED");
  assert.deepEqual(gasFees(100n), { maxPriorityFeePerGas: 1_000_000n, maxFeePerGas: 2_000_000n });
  assert.equal(gasFees(5_000_000n).maxFeePerGas, 6_000_000n);
});
