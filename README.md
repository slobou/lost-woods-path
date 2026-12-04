# Bosque del Velo — Lost Woods Path

Mini-juego on-chain para **Pura Vida Arcade**: caminas cámaras de un bosque sagrado, lees augurios, cuidas el farol espiritual y eliges un sendero en cada paso. Un fallo cuesta corazones; la niebla (TTL corto) borra el rastro si te demoras. Cinco aciertos abren la Puerta del Guardián.

- **App:** https://lost-woods-path.vercel.app
- **Red:** Stellar **Testnet** únicamente
- **Contrato:** `CBXKTPFPIAJKR6IVGTERNDU6BAAB7TJZQIQKZ647AP4RPMYJSKGKBIZG`
- **Explorador:** https://stellar.expert/explorer/testnet/contract/CBXKTPFPIAJKR6IVGTERNDU6BAAB7TJZQIQKZ647AP4RPMYJSKGKBIZG

> Ejercicio práctico del Oppia Bootcamp. Estética de bosque brumoso y santuario (inspiración de mood general de aventuras de bosque sagrado). Nombres, criaturas, ítems y arte son **originales** — sin IP de terceros.

---

## Cómo jugar (una línea)

Conecta wallet en Testnet, enciende el farol y elige Izquierda/Centro/Derecha: cuida corazones y luz, usa augurios con cautela, guarda la racha o limpia la Puerta del Guardián en cinco aciertos.

---

## Reglas on-chain

| Pieza | Detalle |
|-------|---------|
| Senderos | `path` es **u32** `0/1/2` (Izquierda/Centro/Derecha) |
| Corazones | Empiezas con 3; un fallo resta 1; a 0 → `Lost` |
| Farol | Empiezas con 6 (máx. 8); cada intento quema 1; un acierto restaura +2 |
| Augurio | Hint 1/2/3 para el próximo paso; ~2 de 3 veces apunta al camino correcto |
| Cámaras | 0 Arboleda → 1 Hondonada → 2 Santuario Ámbar → 3 Puerta del Guardián |
| Clear | Racha de 5 aciertos → `Cleared` + score persistente |
| Bank | `bank_run` guarda racha/gemas sin clear → `Banked` |

Estados: `Walking` · `Cleared` · `Lost` · `Banked`.

### Funciones

| Función | Quién firma | Qué hace |
|---------|-------------|----------|
| `start_run` | jugador | Abre caminata (storage temporal) |
| `choose_path` | jugador | Elige sendero (`u32` 0–2) |
| `bank_run` | jugador | Guarda progreso y cierra la caminata |
| `get_run` | nadie | Lee corrida o error si el fog la borró |
| `get_score` | nadie | Mejor racha, clears, gemas, banks |
| `global_best` | nadie | Mejor clear de este deploy |
| `steps_to_clear` | nadie | Meta (5) |

### Camino correcto (entropía del ledger)

Al `start_run`, el contrato fija un `seed` con secuencia del ledger + timestamp + PRNG de Soroban. Para el paso `n`:

```text
derive(seed, n) = mix(seed, n) % 3
```

Justo respecto al ledger y auditable en pruebas. El cliente **debe** enviar el path como `ScU32` (no como enum de símbolos); enviar un `vec[symbol]` provoca `WasmVm InvalidAction`.

### TTL como mecánica

| Dato | Storage | Threshold / extend_to | Rol narrativo |
|------|---------|------------------------|---------------|
| Caminata activa | temporary | 100 / 250 ledgers | La niebla: si no juegas, expira → `NoActiveRun` |
| Tras acertar | temporary renew | 100 / 250 | El farol empuja la niebla |
| Scores / clears / banks | persistent | 17_280 / 518_400 | El santuario recuerda; `extend_ttl` al actualizar |

El farol on-chain (recurso que se quema) y el TTL corto cuentan la misma idea: **no puedes quedarte infinito en el velo**.

---

## Pruebas

```bash
export DEVELOPER_DIR=/Library/Developer/CommandLineTools   # si hace falta en macOS
cargo test
```

Incluye regresión `camino_como_u32_no_trampa`, corazones, farol, bank, TTL y clear del guardián.

---

## Frontend

```bash
cd frontend
npm install
npm run dev
```

```bash
NEXT_PUBLIC_CONTRACT_ID=CBXKTPFPIAJKR6IVGTERNDU6BAAB7TJZQIQKZ647AP4RPMYJSKGKBIZG
```

---

## Build y deploy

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
src/lib.rs                     contrato
src/test.rs                    pruebas
frontend/src/app/              escena + HUD
frontend/src/components/       ForestScene (SVG)
frontend/src/lib/chain.ts      cliente Testnet (path = u32)
README.md
```
