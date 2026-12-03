# Bosque Perdido — Lost Woods Path

Mini-juego on-chain para **Pura Vida Arcade**: entras al bosque, eliges un sendero en cada paso y sales solo si aciertas una racha seguida. Un camino incorrecto termina la corrida. La niebla (TTL corto en storage temporal) borra el rastro si te demoras.

- **App:** *(Vercel — se actualiza al desplegar)*
- **Red:** Stellar **Testnet** únicamente
- **Contrato:** `CCJQQI45HLQJNEYWOXRTAFDRWBRVKKNACLBLOGDZ73A62XAXNQVDPLEB`
- **Explorador:** https://stellar.expert/explorer/testnet/contract/CCJQQI45HLQJNEYWOXRTAFDRWBRVKKNACLBLOGDZ73A62XAXNQVDPLEB

> Ejercicio práctico del Oppia Bootcamp. Estética inspirada en bosques brumosos de aventura; nombres y assets propios (Bosque Perdido / Lost Grove). Sin IP de terceros.

---

## Cómo jugar (una línea)

Conecta una wallet en Testnet, inicia una caminata y en cada paso elige Izquierda, Centro o Derecha: cinco aciertos seguidos limpian el bosque; uno fallido (o un TTL vencido) te pierde en la niebla.

---

## El contrato

Rust + Soroban SDK 28, con el patrón de clase: `__constructor`, `DataKey`, `require_auth`, errores propios y `extend_ttl`.

| Función | Quién firma | Qué hace |
|---------|-------------|----------|
| `start_run` | jugador | Abre una corrida activa (storage temporal) |
| `choose_path` | jugador | Elige `Left` / `Center` / `Right` |
| `get_run` | nadie | Lee la corrida o error si el fog la borró |
| `get_score` | nadie | Mejor racha y clears del jugador |
| `global_best` | nadie | Mejor clear visto en este deploy |
| `paths_to_clear` | nadie | Meta de aciertos (5) |

Estados: `Walking` → `Cleared` o `Lost`.

### Camino correcto (entropía del ledger)

Al llamar `start_run`, el contrato guarda un `seed` mezclado de:

1. `env.ledger().sequence()`
2. `env.ledger().timestamp()`
3. `env.prng().gen()` (PRNG de Soroban, sembrado por el ledger)

Para el paso `n`, el camino correcto es:

```text
derive(seed, n) = mix(seed, n) % 3
```

con una mezcla determinista (`wrapping_mul` / `wrapping_add`). El jugador no elige el seed; dado el seed, cada paso es reproducible. Eso hace el resultado **justo respecto al ledger** y auditable en las pruebas (`derive_path_es_determinista`).

> Nota práctica: la simulación de Soroban puede revelar el resultado de una llamada antes de firmarla. Este demo prioriza claridad pedagógica del seed + TTL; un diseño anti-simulación pediría commit-reveal.

### TTL como mecánica de juego

| Dato | Storage | Threshold / extend_to | Por qué |
|------|---------|------------------------|---------|
| Corrida activa (`Run`) | **temporary** | 100 / 250 ledgers (~8–20 min) | La niebla es real: si no juegas, la entrada expira y `get_run` / `choose_path` fallan con `NoActiveRun` |
| Tras acertar un paso | temporary renew | mismos 100 / 250 | Cada acierto empuja la niebla: renuevas el TTL corto |
| Tras perder | temporary renew breve | 100 / 250 | Puedes leer el `Lost`; luego el fog se lo lleva |
| Score / clears / global best | **persistent** | 17_280 / 518_400 | High scores y clears merecen vida larga; se extienden al actualizar |

Constantes en [`src/lib.rs`](src/lib.rs): `RUN_TTL_*`, `SCORE_TTL_*`, `PATHS_TO_CLEAR`.

---

## Pruebas

```bash
export DEVELOPER_DIR=/Library/Developer/CommandLineTools   # si hace falta en macOS
cargo test
```

Cubre reglas de juego, auth, score, TTL corto en corrida, renovación al acertar, TTL largo tras clear, y expiración al avanzar el ledger pasado `RUN_TTL_EXTEND_TO`.

---

## Frontend

Next.js (App Router) + Tailwind + Stellar Wallets Kit. Solo Testnet.

```bash
cd frontend
npm install
npm run dev
```

Variables opcionales:

```bash
NEXT_PUBLIC_CONTRACT_ID=CCJQQI45HLQJNEYWOXRTAFDRWBRVKKNACLBLOGDZ73A62XAXNQVDPLEB
```

---

## Build y deploy del contrato

```bash
export DEVELOPER_DIR=/Library/Developer/CommandLineTools
stellar contract build
stellar contract deploy \
  --wasm target/wasm32v1-none/release/lost_woods_path.wasm \
  --source <IDENTITY> \
  --network testnet
```

---

## Estructura

```text
src/lib.rs          contrato
src/test.rs         pruebas
frontend/           app Next.js
README.md           este archivo
```
