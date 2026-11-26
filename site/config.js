// Site settings. Fill these in as things go live.
export const CONFIG = {
  TICKER: "$HUSH",
  TOKEN_CA: "",            // token contract address once launched on Pons
  PONS_URL: "https://ponsfamily.com",
  X_URL: "",               // e.g. https://x.com/yourhandle
  GITHUB_URL: "",
  CHAIN_ID: 4663,
  CHAIN_NAME: "Robinhood Chain",
  RPC: "https://rpc.mainnet.chain.robinhood.com",
  EXPLORER: "https://robinhoodchain.blockscout.com",
  DROP: "",                // Dead drop contract address after deployment
  DROP_BLOCK: 0,           // block it was deployed in
};
// Bytecode of the Dead drop contract (hand-assembled, 28 bytes of runtime).
// Calldata: 32-byte recipient tag, then the sealed envelope. It rejects ETH and
// emits LOG2(envelope, tag, sender). It stores nothing and has no owner.
export const DROP_INIT = "0x601c80600b6000396000f33415600957600080fd5b33600035602036038060206000376000a200";
