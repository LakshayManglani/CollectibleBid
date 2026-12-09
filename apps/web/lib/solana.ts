import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createSolanaRpc,
  createTransactionMessage,
  formatDecimalFixedPoint,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  lamportsToSol,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Base64EncodedBytes,
  type Instruction,
  type Lamports,
  type TransactionSigner,
} from '@solana/kit';
import {
  ASSET_DISCRIMINATOR,
  AUCTION_DISCRIMINATOR,
  AUCTION_PLATFORM_PROGRAM_ADDRESS,
  BID_DISCRIMINATOR,
  GROUP_DISCRIMINATOR,
  MEMBERSHIP_DISCRIMINATOR,
  decodeAuctionError,
  getAssetDecoder,
  getAuctionDecoder,
  getBidDecoder,
  getGroupDecoder,
  getMembershipDecoder,
  type Asset,
  type Auction,
  type Bid,
  type Group,
  type Membership,
} from '@auction/sdk';

export type ClusterName = 'localnet' | 'devnet';

const rawCluster = process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? 'localnet';
export const SOLANA_CLUSTER: ClusterName =
  rawCluster === 'devnet' ? 'devnet' : 'localnet';

export const SOLANA_CHAIN =
  SOLANA_CLUSTER === 'devnet' ? 'solana:devnet' : 'solana:localnet';

export const SOLANA_RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ??
  (SOLANA_CLUSTER === 'devnet'
    ? 'https://api.devnet.solana.com'
    : 'http://127.0.0.1:8899');

export const SOLANA_WS_URL =
  process.env.NEXT_PUBLIC_SOLANA_WS_URL ??
  (SOLANA_CLUSTER === 'devnet'
    ? 'wss://api.devnet.solana.com'
    : 'ws://127.0.0.1:8900');

export const PROGRAM_ADDRESS = address(
  process.env.NEXT_PUBLIC_PROGRAM_ID ?? AUCTION_PLATFORM_PROGRAM_ADDRESS,
);

const solFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 4,
});

export function formatSol(amountLamports: bigint | number): string {
  const val = typeof amountLamports === 'number' ? BigInt(amountLamports) : amountLamports;
  return `${formatDecimalFixedPoint(solFormatter, lamportsToSol(val as Lamports))} SOL`;
}

export function solStringToLamports(input: string): bigint {
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,9})?$/.test(trimmed)) {
    throw new Error('Enter a valid SOL amount (up to 9 decimals).');
  }
  const [whole, frac = ''] = trimmed.split('.');
  const padded = (frac + '000000000').slice(0, 9);
  return BigInt(whole) * 1_000_000_000n + BigInt(padded);
}

export function shortenAddress(addr: string, chars = 4): string {
  if (addr.length <= chars * 2 + 3) return addr;
  return `${addr.slice(0, chars)}...${addr.slice(-chars)}`;
}

export function toBase64(bytes: Uint8Array): Base64EncodedBytes {
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin) as Base64EncodedBytes;
}

export function decodeBase64(encoded: string): Uint8Array {
  return new Uint8Array(getBase64Encoder().encode(encoded));
}

export interface KeyedAccount<T> {
  address: Address;
  data: T;
  lamports: bigint;
}

export async function fetchAllProgramAccounts(rpcUrl = SOLANA_RPC_URL): Promise<{
  groups: KeyedAccount<Group>[];
  memberships: KeyedAccount<Membership>[];
  auctions: KeyedAccount<Auction>[];
  assets: KeyedAccount<Asset>[];
  bids: KeyedAccount<Bid>[];
}> {
  const rpc = createSolanaRpc(rpcUrl);

  async function queryByDiscriminator<T>(
    disc: Uint8Array,
    decode: (bytes: Uint8Array) => T,
  ): Promise<KeyedAccount<T>[]> {
    const accounts = await rpc
      .getProgramAccounts(PROGRAM_ADDRESS, {
        encoding: 'base64',
        filters: [
          {
            memcmp: {
              offset: 0n,
              bytes: toBase64(disc),
              encoding: 'base64',
            },
          },
        ],
      })
      .send();

    return accounts.map((entry) => {
      const bytes = decodeBase64(entry.account.data[0]);
      return {
        address: entry.pubkey,
        data: decode(bytes),
        lamports: BigInt(entry.account.lamports),
      };
    });
  }

  const [groups, memberships, auctions, assets, bids] = await Promise.all([
    queryByDiscriminator(GROUP_DISCRIMINATOR, (b) => getGroupDecoder().decode(b)),
    queryByDiscriminator(MEMBERSHIP_DISCRIMINATOR, (b) =>
      getMembershipDecoder().decode(b),
    ),
    queryByDiscriminator(AUCTION_DISCRIMINATOR, (b) => getAuctionDecoder().decode(b)),
    queryByDiscriminator(ASSET_DISCRIMINATOR, (b) => getAssetDecoder().decode(b)),
    queryByDiscriminator(BID_DISCRIMINATOR, (b) => getBidDecoder().decode(b)),
  ]);

  return { groups, memberships, auctions, assets, bids };
}

export interface SimulationSummary {
  ok: boolean;
  unitsConsumed: number;
  estimatedFeeLamports: bigint;
  errorMessage?: string;
  logs: string[];
}

export async function simulateInstructions(params: {
  rpcUrl?: string;
  payer: TransactionSigner;
  instructions: Instruction[];
}): Promise<SimulationSummary> {
  const rpc = createSolanaRpc(params.rpcUrl ?? SOLANA_RPC_URL);
  try {
    const { value: latestBlockhash } = await rpc.getLatestBlockhash().send();
    const msg = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(params.payer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
      (m) => appendTransactionMessageInstructions(params.instructions, m),
    );
    const compiled = compileTransaction(msg);
    const wire = getBase64EncodedWireTransaction(compiled);
    const sim = await rpc
      .simulateTransaction(wire, {
        encoding: 'base64',
        sigVerify: false,
      })
      .send();

    const logs = sim.value.logs ? [...sim.value.logs] : [];
    const unitsConsumed = Number(sim.value.unitsConsumed ?? 0n);
    const estimatedFeeLamports = 5_000n;

    if (sim.value.err) {
      const errText = `${JSON.stringify(sim.value.err)}\n${logs.join('\n')}`;
      const decoded = decodeAuctionError(new Error(errText));
      return {
        ok: false,
        unitsConsumed,
        estimatedFeeLamports,
        errorMessage: decoded.message,
        logs,
      };
    }

    return {
      ok: true,
      unitsConsumed,
      estimatedFeeLamports,
      logs,
    };
  } catch (err) {
    return {
      ok: false,
      unitsConsumed: 0,
      estimatedFeeLamports: 5_000n,
      errorMessage: decodeAuctionError(err).message,
      logs: [],
    };
  }
}


