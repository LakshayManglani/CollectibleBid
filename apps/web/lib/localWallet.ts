import {
  createKeyPairFromPrivateKeyBytes,
  getAddressEncoder,
  getAddressFromPublicKey,
  getTransactionCodec,
  partiallySignTransaction,
  signBytes,
} from '@solana/kit';
import { SOLANA_CLUSTER } from '@/lib/solana';

const STORAGE_KEY = 'collectiblebid:surfpool-local-seed';
const WALLET_ICON =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZTVlN2ViIiBzdHJva2Utd2lkdGg9IjIiPjxwYXRoIGQ9Ik00IDdoMTZ2MTBINHoiLz48Y2lyY2xlIGN4PSIxNiIgY3k9IjEyIiByPSIxLjUiLz48L3N2Zz4=';

let registrationStarted = false;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function getOrCreateLocalSeed(): Uint8Array {
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY);
    if (existing) {
      const decoded = hexToBytes(existing);
      if (decoded) return decoded;
    }
  } catch {
    // Ignore storage read restrictions and fall back to ephemeral seed.
  }

  const seed = new Uint8Array(32);
  crypto.getRandomValues(seed);
  try {
    window.localStorage.setItem(STORAGE_KEY, bytesToHex(seed));
  } catch {
    // Ignore storage write errors.
  }
  return seed;
}

/** Builds a Wallet Standard object backed by a persistent local Ed25519 keypair. */
export async function createLocalWalletStandardAdapter(seedBytes: Uint8Array) {
  const keyPair = await createKeyPairFromPrivateKeyBytes(seedBytes);
  const walletAddress = await getAddressFromPublicKey(keyPair.publicKey);
  const publicKey = new Uint8Array(getAddressEncoder().encode(walletAddress));
  const transactionCodec = getTransactionCodec();
  const listeners = new Set<(properties: { accounts?: readonly unknown[] }) => void>();

  const account = Object.freeze({
    address: walletAddress,
    publicKey,
    chains: Object.freeze(['solana:localnet']),
    features: Object.freeze(['solana:signTransaction', 'solana:signMessage']),
    label: 'Surfpool Local Wallet',
    icon: WALLET_ICON,
  });

  const wallet = {
    version: '1.0.0' as const,
    name: 'Surfpool Local Wallet',
    icon: WALLET_ICON,
    chains: ['solana:localnet'] as const,
    accounts: [account] as const,
    features: {
      'standard:connect': {
        version: '1.0.0' as const,
        connect: async () => ({ accounts: wallet.accounts }),
      },
      'standard:disconnect': {
        version: '1.0.0' as const,
        disconnect: async () => {},
      },
      'standard:events': {
        version: '1.0.0' as const,
        on: (
          event: string,
          listener: (properties: { accounts?: readonly unknown[] }) => void,
        ) => {
          if (event === 'change') {
            listeners.add(listener);
          }
          return () => {
            listeners.delete(listener);
          };
        },
      },
      'solana:signTransaction': {
        version: '1.0.0' as const,
        supportedTransactionVersions: ['legacy', 0] as const,
        signTransaction: async (
          ...inputs: ReadonlyArray<{ transaction: Uint8Array }>
        ) =>
          Promise.all(
            inputs.map(async (input) => {
              const decoded = transactionCodec.decode(input.transaction);
              const signed = await partiallySignTransaction([keyPair], decoded);
              return {
                signedTransaction: new Uint8Array(transactionCodec.encode(signed)),
              };
            }),
          ),
      },
      'solana:signMessage': {
        version: '1.0.0' as const,
        signMessage: async (
          ...inputs: ReadonlyArray<{ message: Uint8Array }>
        ) =>
          Promise.all(
            inputs.map(async (input) => {
              const sig = await signBytes(keyPair.privateKey, input.message);
              return {
                signedMessage: new Uint8Array(input.message),
                signature: new Uint8Array(sig),
              };
            }),
          ),
      },
    },
  };

  return wallet;
}

/**
 * Registers a Wallet Standard localnet wallet ONLY when running against localnet
 * (Surfpool) so local developers can sign transactions even when browser
 * extensions like Phantom do not support custom http://127.0.0.1:8899 RPCs.
 */
export async function registerSurfpoolLocalWallet(): Promise<void> {
  if (typeof window === 'undefined' || SOLANA_CLUSTER !== 'localnet') return;
  if (registrationStarted) return;
  registrationStarted = true;

  try {
    const seed = getOrCreateLocalSeed();
    const wallet = await createLocalWalletStandardAdapter(seed);
    const registerInto = (api: { register: (w: unknown) => void }) => {
      try {
        api.register(wallet);
      } catch {
        // Ignore duplicate registration across HMR reloads.
      }
    };

    window.addEventListener('wallet-standard:app-ready', (event) => {
      const detail = (event as CustomEvent<{ register?: (w: unknown) => void }>).detail;
      if (typeof detail?.register === 'function') {
        registerInto({ register: detail.register });
      }
    });

    window.dispatchEvent(
      new CustomEvent('wallet-standard:register-wallet', {
        detail: (api: { register: (w: unknown) => void }) => registerInto(api),
      }),
    );
  } catch {
    registrationStarted = false;
  }
}
