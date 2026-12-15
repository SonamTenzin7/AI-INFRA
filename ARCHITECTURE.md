# AI Data Centre Engineering Simulator — Architecture

## 1. Goals that shape the architecture

1. **The 3D scene is the main surface for learning.** Panels explain what is in the scene. They do not replace it.
2. **One source of truth for physics.** Every number shown on screen (temperatures, flows, kW) comes from pure TypeScript functions in `src/sim/`. The same functions drive the 3D visuals, the dashboard and the calculator. Nothing is animated at random.
3. **Hardware numbers can be traced to a source.** Each hardware value in `src/data/hardware.ts` has a `status`:
   - `datasheet`: from an NVIDIA product page or datasheet.
   - `reported`: from public NVIDIA or OEM statements; check it against the current datasheet.
   - `assumption`: an educational assumption, shown with a badge in the UI.
4. **Educational models are labelled as simplified.** The UI always separates them from OEM-certified engineering calculations.

## 2. Technology

| Concern | Choice | Reason |
|---|---|---|
| Build | Vite + React 19 + TypeScript | Fast HMR, strict types |
| 3D | three.js + React Three Fiber + Drei | Declarative scene graph; OrbitControls / PointerLockControls / Html / Lightformer |
| State | Zustand (+ `persist` for bookmarks and progress) | Shared between the scene and the DOM UI without React context churn |
| UI | Tailwind CSS v4 | Dense, dark, engineering-style panels |
| Charts | Recharts (Stage 6) | Live time-series |
| Tests | Vitest | Physics and budget functions are pure and unit-tested |
| Renderer | WebGL2 now; WebGPU opt-in later | Drei helpers depend on WebGL. A WebGPU path (`three/webgpu`) is planned as an opt-in flag once the scene uses only node-compatible materials. |

**Performance on Apple Silicon:**
- Geometries and materials are shared, so the GPU holds one copy of each.
- Level of detail: only the selected rack renders detailed server faces, and only the pulled-out server renders its internals.
- One shadow-casting light. Decorative meshes have `raycast` disabled.
- DPR is capped at 1.75.
- The environment lighting is generated locally from Lightformers, so no HDR file is downloaded.

## 3. Folder and component hierarchy

```
src/
  data/
    hardware.ts      B200 / B300 system specs, each with status and source
    knowledge.ts     Component knowledge base: what / why / interactions / engineering
    layout.ts        Hall layout: pods, rows, racks, rack items, camera framings, collision boxes
  sim/
    coolant.ts       Q = ṁ·cp·ΔT, fluid properties, flow and ΔT solvers (+ tests)
    rack.ts          Rack budget: power, GPUs, heat split liquid/air, flow requirement (+ tests)
    cooling.ts       steady-state loop model: pump/system curves, ε-NTU CDU HX, pressures, per-rack/server/GPU flows (+ tests)
    probe.ts         coolant readings at any clicked pipe / cold plate / CDU
    useCooling.ts    memoised model shared by the scene and the UI
    thermal.ts       transient lumped-capacitance loop + GPU model (+ tests)
    engine.ts        real-time runner, history, live merge into the CoolingState shape
    power.ts         2N power chain (utility → PSU): sources, ATS, UPS/battery state machines, busway breakers, losses, PUE (+ tests)
    (Stage 7) faults.ts    fault injection and propagation
  store/
    useAppStore.ts   camera mode, selection, rack/server interaction state, bookmarks
  scene/
    Scene.tsx        <Canvas>, lights, environment, fog
    CameraRig.tsx    orbit + WASD, first-person walk with collision, smooth camera moves
    WalkPicker.tsx   centre-screen picking while the pointer is locked
    Hall.tsx         floor, walls, containment, ceiling lights, zone labels
    Rack.tsx         rack frame, door, rear manifolds, rack PDUs, item faces
    RackItem.tsx     server / switch faces; slides out on rails
    ServerInternals.tsx  HGX baseboard, GPU modules + cold plates, NVSwitch, CPUs, DIMMs,
                         NVMe, NICs, PSUs, fans, internal coolant tubing, quick-disconnects
    Cdu.tsx          in-row CDU with opening door and internals (pumps spin at the model's rpm)
    flow.ts          flow shader (chevrons move at real velocity, colour = temperature)
    FlowSync.tsx     pushes model temperatures/velocities into the pipe materials
    Facility.tsx     network racks, electrical room, mechanical room, utility yard
    Overhead.tsx     TCS supply/return headers, facility water, busway, fibre trays
    Pickable.tsx     common hover/click wrapper (also usable from WalkPicker)
    materials.ts     shared materials
  ui/
    TopBar.tsx       title, breadcrumb, camera mode
    LeftPanel.tsx    navigation, legend, bookmarks, build status
    Inspector.tsx    knowledge-base card for the selected component
    RackPanel.tsx    rack contents and live rack budget
    SpecCard.tsx     B200 vs B300 comparison with source badges
    HoverTip.tsx     cursor tooltip; WalkOverlay.tsx crosshair and lock prompt
```

## 4. Interaction model (Stages 1–2)

```
Hall (orbit or walk)
 └─ click rack ─────────► Rack view (camera moves to the rack front)
     └─ click door ─────► door swings open
         └─ click server ► server slides out on its rails (camera follows)
             └─ "Open chassis" ► lid lifts off
                 └─ click part ► Inspector: name · what · why · interactions · engineering
```
`Esc` / "Back" goes up one level. Every inspectable object can be bookmarked.

## 5. Simulation model (overview — built from Stage 3 onwards)

**Steady state (all stages):**
- Heat to the coolant is `Q_liq = f_liq · P_IT`. Here `f_liq` is the share of heat captured by the cold plates (an assumption, typically 0.7–0.9 for cold-plate DLC). The rest, `Q_air = (1-f_liq)·P_IT`, goes to the room air.
- Mass flow: `ṁ = Q / (cp·ΔT)`. Volumetric flow: `V̇ = ṁ / ρ`.
- Coolant outlet temperature: `T_out = T_in + Q / (ṁ·cp)`.
- CDU: a liquid-to-liquid heat exchanger modelled with the ε-NTU method, `Q_hx = ε·C_min·(T_tcs,ret − T_fws,sup)`.
- Pump affinity laws: `Q ∝ N`, `Δp ∝ N²`, `P_shaft ∝ N³`. The system curve is `Δp = k·V̇²`, and the operating point is where the pump curve meets it.
- GPU case temperature: `T_case = T_coolant,local + P_gpu · R_th,cp`. `R_th,cp` (the cold-plate thermal resistance, in K/W) is an assumption and depends on flow, `R ∝ V̇^-0.8`.

**Transient (Stage 4):** each GPU, cold plate and coolant node has a lumped heat capacity `C·dT/dt = Σ Q_in − Σ Q_out`. The model is integrated with a fixed-step semi-implicit Euler solver at 20 Hz, separate from the render loop. This shows realistic time constants when a pump trips.

**Power (Stage 5, `src/sim/power.ts`):** a 2N topology with two independent sides. Each side runs utility (11 kV) → transformer (5 MVA) → LV board ← generator via ATS → UPS (1 MW modules, Li-ion battery) → output PDU → one busway per row → rack PDU → 2 of the server's 4 PSUs.
- Every 50 ms step, the model calculates three-phase currents `I = P/(√3·V_LL·PF)`, busway `3·I²·R` loss and voltage drop, transformer `P0 + Pk·(S/Sr)²` loss, UPS loss from an efficiency-vs-load curve, PSU loss from the 80 PLUS Titanium minimums, and battery state of charge `dSOC/dt = −P_batt/E`.
- Timed state machines run detect → generator start → ATS transfer → UPS walk-in → retransfer, plus the UPS overload/fault transfer to static bypass.
- Busway breakers use an educational inverse-time curve `t = k/((I/In)²−1)`.
- Coupling to the thermal model (one step per tick, power first): CDU pump A/B are fed from side A/B (from the UPS or the LV board, user choice). A row with no live feed shuts its servers down. A row on one feed caps GPU power to what two 6.6 kW PSUs can deliver.
- `PUE = facility input / IT input`. Cooling-plant power is an assumption per kW of liquid and air heat.

**PUE:** `(P_IT + P_cooling + P_losses) / P_IT`.

**Alarms (Stage 6, `src/sim/alarms.ts`):** every 0.25 s of simulated time the model evaluates conditions against user thresholds, after ISA-18.2 practice:
- **Conditions:** GPU and CPU temperature, flow below what the design ΔT needs, setpoint not held, CDU utilisation, pump failure (warning with a running standby, critical without), leak rope sensor, expansion-tank low and low-low levels, rack power vs rating, UPS on battery/bypass/off, generator failed, busway loading or trip, single feed, and power-capped GPUs.
- **States and handling:** a 2 s on-delay before raising; active-unacknowledged → acknowledged → cleared, and a condition that clears unacknowledged stays listed until acknowledged; escalation re-annunciates; the history keeps the last 100.
- **Physics added for it:**
  - CPU lumped nodes (350 W per CPU from Intel ARK, cold-plate R ∝ V̇^-0.8).
  - Loop inventory with a 60 L expansion tank. A leak drains it, the rope sensor alarms after 0.5 L, and at low-low level the CDU stops its pumps.

## 6. Development roadmap

| Stage | Scope | Status |
|---|---|---|
| 1 | Hall environment, orbit + walk cameras, WASD, picking, zone labels | **Built** |
| 2 | Racks, B200/B300 HGX servers, door → pull-out → open chassis → inspect, knowledge base, spec comparison, rack budget, bookmarks | **Built** |
| 3 | Liquid-cooling architecture: CDUs you can open (HX, N+1 pumps, filter, tank, valve), flow-shaded TCS/FWS loops with chevrons that move at the computed velocity and colour by temperature, pipe probes, steady-state loop model and controls | **Built** |
| 4 | Transient thermal solver (lumped capacitance, 50 ms fixed step, 1×/10×/60×), pump spin-down and 5 s failover, PI-controlled FWS valve, GPU throttling and latched shutdown, live 3D/probes/panels, event log and live charts | **Built** |
| 5 | Power chain model + scene (utility → GPU), UPS events | **Built** |
| 6 | Dashboard (KPI tiles, 6 live charts, per-row table, rack power map), alarm system (on-delay, ack, escalation, history, configurable thresholds, 3D beacons), CPU thermal nodes, coolant leak + expansion-tank model, rack configurator | **Built** |
| 7 | Fault lab (10 faults) with diagnosis and recovery | Planned |
| 8 | 12 curriculum modules, gated exercises, knowledge checks | Planned |
| 9 | Facility design challenge + engineering report export | Planned |
