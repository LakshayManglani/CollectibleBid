# CollectibleBid — Seller-Controlled Auction Protocol on Solana

A decentralized physical-collectible auction platform built with **Anchor**, **Codama + `@solana/kit`**, **Next.js + `shadcn/ui`**, **Pinata IPFS (with on-chain SHA-256 verification)**, and **PostgreSQL (Prisma)** for wallet-authenticated shipping handoff.

---

## Live Devnet Deployment

- **Network:** Solana Devnet (`sBPFv3`)
- **Program ID:** `9ihKvT5XyzYtnaForWvbxx7cjQnuartLRhDzgGi3zxaE`
- **Program Explorer:** <https://explorer.solana.com/address/9ihKvT5XyzYtnaForWvbxx7cjQnuartLRhDzgGi3zxaE?cluster=devnet>
- **Deploy Transaction:** `5FMXLLBUmb8JfhdghC2q1sSAXv4bWK9sFRtPxED1W8afq3h18b9UNKDww1ihYNkg8BCnYmrWLVxRy1dHs9UXzWQP`
- **ProgramData Account:** `78u3nrUgou8mz6YJHzdXdQg3qBWADK8MJgxvTNay22Ua`
- **Anchor IDL Metadata Account:** `2zvxVeZPWEghRG1FD5ecnmZSDABFM7Vw9mQ64isMAPa3`

---

## Passing Devnet Tests Screenshot

Run `pnpm test:devnet` from this directory to execute the full 10-instruction live Devnet integration suite and refusal checks:

![Passing Devnet Integration Tests](docs/devnet-tests.png)

Latest observed test suites (run against live Devnet, LiteSVM, Surfpool, and Web helpers):
- **Devnet Integration (`pnpm test:devnet`):** 5/5 suites passed against `9ihKvT5XyzYtnaForWvbxx7cjQnuartLRhDzgGi3zxaE` on `https://api.devnet.solana.com`
- **Rust Requirement + Stateful Solvency Fuzz Suite (`NO_DNA=1 anchor test`):** 37 integration tests across 4 files + `proptest` (`inv_01_to_06_stateful_solvency_fuzz`) passed (covering all 67 requirements and `INV-01`..`INV-06`)
- **Embedded Surfpool E2E (`pnpm test:e2e`):** full 10-instruction lifecycle passed
- **Web Lib & Auth Tests (`pnpm test:web`):** 6/6 tests passed (Ed25519 signature verification, URI allowlist, SHA-256 metadata check, SDK helpers, localnet Wallet Standard adapter, search filter)

---

## Program Specifications

### State Accounts

| Account | Seeds | Key Fields | Purpose |
|---|---|---|---|
| `Group` | `["group", seller, group_id]` | `seller`, `group_id`, `entry_deposit`, `bump` | Seller-owned collector club gating auctions with a refundable SOL deposit. |
| `Membership` | `["member", group, bidder]` | `group`, `bidder`, `deposit`, `bump` | One PDA per `(group, bidder)` avoiding array realloc limits; stores entry SOL. |
| `Auction` | `["auction", seller, auction_id]` | `seller`, `auction_id`, `visibility`, `group`, `asset_count`, `bump` | Container holding `Public` or `GroupGated` collectible assets. |
| `Asset` | `["asset", auction, asset_id]` | Terms, IPFS URI + SHA-256, `highest_bid`, `highest_bidder`, `total_refundable`, `status`, `winner` | Single physical collectible listing with immutable terms and live escrow totals. |
| `Bid` | `["bid", asset, bidder]` | `asset`, `bidder`, `locked`, `refundable`, `bump` | Per-bidder ledger separating active locked bid from withdrawable refund. |
| `Vault` | `["vault", asset]` | System-owned PDA | Program-controlled lamport escrow isolated per collectible asset. |

### Instruction Set (`IX-01` .. `IX-10`)

1. **`create_group(group_id, entry_deposit)`** — Creates a collector club requiring `entry_deposit > 0`.
2. **`join_group()`** — Locks `entry_deposit` into a new `Membership` PDA (`seller` cannot self-join).
3. **`leave_group()`** — Closes the member's `Membership` PDA and returns `entry_deposit + rent`.
4. **`create_auction(auction_id, visibility)`** — Creates a `Public` or `GroupGated` auction (`GroupGated` verifies `group.seller == seller`).
5. **`add_asset(asset_id, starting_price, min_increment, start_time, end_time, description_uri, description_hash)`** — Registers an immutable collectible listing (`starting_price > 0`, `min_increment > 0`, `start_time > clock`, `end_time > start_time`, `uri <= 200 bytes`) and initializes its rent-exempt `Vault`.
6. **`remove_asset()`** — Seller-only removal strictly when `highest_bidder.is_none()`, closing `Asset` and `Vault`.
7. **`place_bid(target_bid)`** — Enforces bidding window, blocks seller self-bidding, verifies `Membership` for `GroupGated` auctions, validates `target_bid >= starting_price` (or `highest_bid + min_increment`), debits only `delta = target_bid.saturating_sub(bidder.refundable)`, updates displaced leader's `refundable`, and transfers SOL to `Vault`.
8. **`settle_asset()`** — Permissionless 1-step post-expiry settlement (`clock >= end_time`): pays `highest_bid` to seller, sets `AssetStatus::Settled` and `winner`, closes winner `Bid` PDA (0-bid assets close directly with 0 SOL transfer).
9. **`withdraw_refund()`** — Pull-based claim transferring `bid.refundable` from `Vault` to bidder, decrementing `asset.total_refundable`, and closing the bidder's `Bid` PDA.
10. **`close_settled_asset()`** — Seller reclaims `Asset` + `Vault` rent once `status == Settled` and `total_refundable == 0`.

### Solvency Invariants (`INV-01` .. `INV-06`)

- **`INV-01` (Vault Solvency):** `vault.lamports() >= rent_min + asset.highest_bid + asset.total_refundable`.
- **`INV-02` (Per-Bidder Refund Conservation):** Sum of all `Bid.refundable` under an asset equals `asset.total_refundable`.
- **`INV-03` (Unique Leader Accounting):** Only the active `highest_bidder` has `bid.locked == asset.highest_bid > 0`; all other bidders have `bid.locked == 0`.
- **`INV-04` (Raw-Transfer Safety):** Raw SOL sent directly to a vault cannot corrupt accounting; only tracked fields govern payouts and cleanup.
- **`INV-05` (Cross-Asset Isolation):** Every asset owns an isolated `Vault`; settling or withdrawing on Asset A never alters Asset B.
- **`INV-06` (Immutable Outcome):** Once `status == Settled`, bids, removals, and re-settlements are permanently blocked.

---

## Monorepo Layout

- `programs/auction-platform/` — Anchor Rust program (`IX-01`..`IX-10`), LiteSVM requirement tests, and stateful `proptest` solvency fuzzer
- `packages/sdk/` — Codama-generated TypeScript SDK (`@solana/kit`), PDA helpers, top-up delta math, SHA-256 verification, Anchor error decoder, Surfpool & Devnet E2E test runners
- `apps/web/` — Next.js App Router frontend with `shadcn/ui`, Explore (`Auctions -> Collectibles -> Clubs`), Seller Studio (`Sidebar` + modal creation + analytics chart), live WebSocket bidding, Pinata IPFS + SHA-256 verification, and Prisma PostgreSQL fulfillment handoff

---

## Reproducible Setup & Verification

### 1. Install & Generate Clients

```bash
pnpm install
pnpm sdk:gen
pnpm --filter @auction/web exec prisma generate
```

### 2. Build the Anchor Program

- **Local / Anchor:**

  ```bash
  NO_DNA=1 anchor build
  ```

- **Solana Devnet (`sBPFv3`, SIMD-0500 compatible):**

  ```bash
  cargo-build-sbf \
    --manifest-path programs/auction-platform/Cargo.toml \
    --tools-version v1.57 \
    --arch v3 \
    --sbf-out-dir target/deploy
  ```

### 3. Run All Test Suites

```bash
# Rust unit, requirement (67 cases), and stateful proptest solvency fuzzing
NO_DNA=1 anchor test

# Live Solana Devnet E2E lifecycle (IX-01..IX-10 + security refusals)
pnpm test:devnet

# Local Surfpool E2E lifecycle
pnpm test:e2e

# Frontend library, auth signature, metadata & SearchSelect unit tests
pnpm test:web
```

### 4. Run the Web App Locally (Surfpool or Devnet)

1. Copy env and configure PostgreSQL (`docker compose up -d`) + Pinata JWT (`PINATA_JWT`, `NEXT_PUBLIC_PINATA_GATEWAY`):

   ```bash
   cp .env.example apps/web/.env.local
   docker compose up -d
   pnpm --filter @auction/web exec prisma migrate dev --name init
   ```

2. To point the frontend at **Solana Devnet**, set in `apps/web/.env.local`:

   ```env
   NEXT_PUBLIC_SOLANA_CLUSTER=devnet
   NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com
   NEXT_PUBLIC_SOLANA_WS_URL=wss://api.devnet.solana.com
   NEXT_PUBLIC_PROGRAM_ID=9ihKvT5XyzYtnaForWvbxx7cjQnuartLRhDzgGi3zxaE
   ```

3. Launch Next.js:

   ```bash
   pnpm dev:web
   ```

---

## Team

- **Lakshay Manglani**
- **Utkarsh Saxena**
- **Santhoshini**
