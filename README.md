# Lost Woods Dash

Pura Vida Arcade — top-down **8-bit Lost Woods** run on Stellar Testnet.

You move in real time (WASD / arrows / tap). The contract only sees two moments: when the run starts (seed + short TTL) and when you submit the move list for deterministic replay, score, and clear.

- **App:** https://lost-woods-path.vercel.app
- **Red:** Stellar **Testnet**
- **Contrato:** `CAHE42BOCCSVBGQ4ZAXJBENADNX2RUPO7Q2O2ESN6OEW62GXMEWIGUSS`
- **Explorador:** https://stellar.expert/explorer/testnet/contract/CAHE42BOCCSVBGQ4ZAXJBENADNX2RUPO7Q2O2ESN6OEW62GXMEWIGUSS

> Oppia Bootcamp practice project. Zelda-flavored mood for learning; pixel art and chiptune are original (canvas + WebAudio), not ripped assets.

---

## Redesign note

Earlier builds were “three buttons + wallet each click” and felt dead next to peers like [Selva Brava](https://alejandroqueru.github.io/selva-brava/) (canvas, WASD, particles, HUD) and [Arenal Hi-Lo](https://alejandroqueru.github.io/arenal-hi-lo/) (strong feedback and on-chain stakes). This version keeps the Lost Woods fantasy but switches to **real-time play + seed/replay**, so the chain enforces rules without signing every step.

## Cómo jugar (una línea)

Conectá wallet, firmá `start_run`, corré el bosque juntando 3 shards y llegá a la fuente sin quedarte sin corazones ni farol; al terminar firmá `submit_run` para que el contrato rejuegue tu secuencia.

### Controles
- **WASD / flechas** o **tocá** el canvas hacia donde querés ir
- HUD: hearts, shards, farol (pasos restantes), score
- **Checkpoint TTL** renueva la niebla on-chain sin cerrar la corrida

---

## Contrato

| Función | Firma | Rol |
|---------|-------|-----|
| `start_run` | jugador | Seed desde ledger/PRNG; run en storage **temporary** (TTL corto) |
| `checkpoint` | jugador | `extend_ttl` de la corrida activa |
| `submit_run(moves)` | jugador | Rejuega `Vec<u32>` (0=N,1=E,2=S,3=W); win/lose + score |
| `get_run` / `get_score` / `global_best` | — | Lecturas |
| `max_steps` / `gems_to_clear` | — | Constantes (90 / 3) |

### Reglas del replay
- Mapa 12×9 generado del `seed` (paredes, 5 shards, 6 trampas, salida)
- Trampa: −1 corazón; a 0 → `Lost`
- Salida con ≥3 shards y corazones > 0 → `Cleared`
- Score: `gems*100 + (90-steps)*5 + hearts*40`
- Máximo 90 pasos

### TTL
| Dato | Storage | Threshold / extend | Idea |
|------|---------|-------------------|------|
| Corrida activa | temporary | 100 / 250 | Niebla: si no jugás, el rastro expira |
| Checkpoint / submit | temporary renew | 100 / 250 | Empujás la niebla |
| Scores / clears | persistent | 17_280 / 518_400 | El santuario recuerda |

### Entropía
`seed = mix(ledger_sequence, timestamp, prng)` en `start_run`. El cliente y el contrato usan las mismas funciones `mix` / `is_wall` / gemas / trampas.

---

## Pruebas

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
NEXT_PUBLIC_CONTRACT_ID=CAHE42BOCCSVBGQ4ZAXJBENADNX2RUPO7Q2O2ESN6OEW62GXMEWIGUSS
```

Canvas pixel art, screen shake, partículas, chiptune WebAudio. Sin firma por movimiento.

---

## Deploy contrato

```bash
stellar contract build
stellar contract deploy \
  --wasm target/wasm32v1-none/release/lost_woods_path.wasm \
  --source <IDENTITY> --network testnet
```
