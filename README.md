# Lost Woods Adventure

Pura Vida Arcade — top-down **Zelda-style 8-bit** adventure on Stellar Testnet.

Explore a bright forest isle, slash monsters, grab the golden key, defeat the shrine boss, and rescue Princess Zelda. You play in real time; the contract only sees `start_run` (seed + short TTL) and `submit_run` (deterministic replay of your action log).

- **App:** https://lost-woods-path.vercel.app
- **Network:** Stellar **Testnet**
- **Contract:** `CBSWGUKOYRU5V3VGLH5XPKQ67IBFXC643ZLOLKC7OD4T6ZKWVO3LUU5X`
- **Explorer:** https://stellar.expert/explorer/testnet/contract/CBSWGUKOYRU5V3VGLH5XPKQ67IBFXC643ZLOLKC7OD4T6ZKWVO3LUU5X

Inspired by the juice and open-map feel of [Selva Brava](https://alejandroqueru.github.io/selva-brava/). Pixel art and chiptune are original (canvas + WebAudio).

---

## How to play (one sentence)

Connect a Testnet wallet, start a seeded adventure, explore with WASD/sword, unlock the dungeon, beat the boss, touch Zelda, then hit **Terminar y cobrar** so the contract replays your log and scores the clear.

### Controls
- **Move:** WASD / arrow keys · **Attack:** Space / J / Z
- **Mobile:** on-screen D-pad + sword button
- **Checkpoint TTL:** renews the fog without ending the run

### Objectives
1. Find the golden key in the overworld  
2. Open the door into the shrine  
3. Defeat the boss (3 HP)  
4. Reach Princess Zelda  

---

## On-chain rules

| Function | Who signs | Role |
|----------|-----------|------|
| `start_run` | player | Ledger/PRNG seed; active run in **temporary** storage (short TTL) |
| `checkpoint` | player | `extend_ttl` on the active run |
| `submit_run(actions)` | player | Replay `Vec<u32>`: `0–3` move, `4` attack |
| `get_run` / `get_score` / `global_best` | — | Reads |
| `max_actions` | — | Cap (180) |

Win = boss HP 0 **and** stand on Zelda’s tile with hearts left.  
Score = `rupees*50 + hearts*30 + (180-actions)*2 + 500(boss) + 1000(rescue)`.

### TTL
| Data | Storage | Threshold / extend | Story |
|------|---------|-------------------|-------|
| Active adventure | temporary | 120 / 300 | Fog — linger and the trail expires |
| Checkpoint / submit | renew short TTL | 120 / 300 | Push the fog back |
| Scores / clears | persistent | 17_280 / 518_400 | Hall of fame |

Seed entropy: ledger sequence + timestamp + Soroban PRNG at `start_run`. Layout (trees, foes, loot, boss) is derived from that seed on both client and contract.

---

## Tests

```bash
export DEVELOPER_DIR=/Library/Developer/CommandLineTools
cargo test
```

---

## Frontend

```bash
cd frontend && npm install && npm run dev
```

```bash
NEXT_PUBLIC_CONTRACT_ID=CBSWGUKOYRU5V3VGLH5XPKQ67IBFXC643ZLOLKC7OD4T6ZKWVO3LUU5X
```

Bright Minish Cap / Wind Waker mood in pixel form: sky blues, saturated greens, warm gold, animated water/grass, sword sparks, screen shake, WebAudio SFX.
